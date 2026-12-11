// Loaded only by the Unix-socket native fixture. No registered routes or real mail.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readHealthCheckAttempt, submitHealthCheckQuote} from '../website-enquiry-intake/airo/homepage-attempt.mjs';

// Only the extracted binding's postgres import resolves here. Observe the real
// driver on the fixture socket without changing the generated SQL or credentials.
let openClient;
export default function fixtureDriver(options) {
  return openClient(options);
}

function observeClient(crm, options, mode, events) {
  assert.equal(options.host, 'writer.fixture.invalid');
  assert.deepEqual(options.ssl, {servername:options.host, rejectUnauthorized:true});
  assert.equal(options.max, 1);
  let wire;
  const connection = mode === 'async-commit'
    ? {...options.connection, synchronous_commit:'off'} : options.connection;
  const client = crm.fixtureClient({...options, connection}, socket => {
    events.push('socket');
    wire = socket;
  });
  return {
    async reserve() {
      const session = await client.reserve();
      async function observed(...args) {
        const rows = await session(...args);
        events.push(rows[0].eligible === true ? 'eligible' : 'ineligible');
        return rows;
      }
      observed.typed = session.typed;
      observed.release = () => session.release();
      observed.unsafe = async (sql, values) => {
        const finish = sql === 'COMMIT';
        const result = await session.unsafe(finish && mode === 'rollback' ? 'ROLLBACK' : sql, values);
        events.push(result.command);
        if (finish && mode === 'lost-commit') throw Error('Synthetic COMMIT reply loss');
        if (result.command === 'SELECT' && mode === 'disconnect') {
          // Drop the actual Unix stream after the provisional receipt, before COMMIT.
          const closed = once(wire, 'close');
          wire.destroy();
          await closed;
          events.push('disconnected');
        }
        return result;
      };
      return observed;
    },
    async end(settings) { await client.end(settings); events.push('closed'); },
  };
}

export async function verifyDedicatedRoute({draft, owner, visitor, crm, openFresh, readWebsiteState, setEmail}) {
  const root = pathToFileURL(draft + '/');
  const src = new URL('src/', root);
  const binding = new URL('frontend/src/lib/website-enquiries/createPostgresWebsitePost.ts', root);
  // Resolve the generated Airo imports without replacing the handoff or either
  // transaction store. The parent supplies the disposable DB and mail aliases.
  const hooks = registerHooks({resolve(name, context, next) {
    if (context.parentURL === binding.href && name === 'postgres') {
      return {shortCircuit:true, url:import.meta.url};
    }
    if (context.parentURL?.startsWith(src.href) && name.endsWith('.js')) {
      if (name.startsWith('@/server/lib/health-check-')) {
        return {shortCircuit:true, url:new URL(name.slice(2, -3) + '.ts', src).href};
      }
      if (name.startsWith('.') && name !== '../db/client.js') {
        return {shortCircuit:true, url:new URL(name.slice(0, -3) + '.ts', context.parentURL).href};
      }
    }
    return next(name, context);
  }});
  try {
    const {createHealthCheckHandler} = await import(new URL('server/api/health-check/POST.ts', src));
    const {createPostgresWebsitePost} = await import(binding);
    const {eq} = await import('drizzle-orm');
    const {enquiries} = await import(new URL('server/lib/health-check-table.ts', src));
    const {enquiryRowToCrmPayload} = await import(new URL('server/lib/health-check-store.ts', src));
    const endpoint = 'https://fixture.invalid/api/website-enquiries';
    const key = 'synthetic-dedicated-route-fixture-only';
    const now = Date.now;
    const answers = {postcode:'AA1 1AA', energyType:'both', contractEnd:'fixture date', annualSpend:'fixture band'};
    const denied = ['wrong-db', 'wrong-login', 'async-commit'];
    const cases = [
      ...['confirmed', 'lost-commit', 'rollback', 'disconnect', ...denied].map(mode => ({mode})),
      {mode:'lost-commit', failMail:visitor},
      {mode:'owner-failure', failMail:owner},
    ];
    for (const [index, {mode, failMail}] of cases.entries()) {
      const submissionId = '00000000-0000-4000-8000-00000000736' + index;
      const body = {source:'health-check-form', businessName:'Synthetic dedicated ' + index,
        contactName:'Fixture contact', email:visitor, sourcePage:'/business-energy-health-check', ...answers};
      const events = [];
      setEmail(async message => {
        events.push(message.to);
        if (message.to === failMail) throw Error('Synthetic mail failure');
      });
      openClient = options => observeClient(crm, options, mode, events);
      const receiver = createPostgresWebsitePost({
        key, hostname:'writer.fixture.invalid', port:5432,
        database:mode === 'wrong-db' ? 'other_fixture' : 'postgres',
        writer:mode === 'wrong-login' ? 'other_writer' : 'fixture_ingestor',
        password:async () => { events.push('unexpected password request'); throw Error('No credentials'); },
      });
      let payload, responseBody, before;
      const handler = createHealthCheckHandler({endpoint, approvedEndpoint:endpoint, key, now,
        async transport(url, init) {
          events.push('transport');
          before = await readWebsiteState(submissionId);
          payload = JSON.parse(init.body);
          const response = await receiver(new Request(url, init));
          responseBody = await response.clone().json();
          events.push(response.status);
          return response;
        },
      }, openFresh);
      const values = new Map();
      let websiteReply, conversions = 0;
      const browser = {
        storage:{getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v)},
        newId:() => submissionId,
        recordConversion:() => { conversions++; },
        async post(path, options) {
          events.push(path);
          const res = {status(n) {this.code=n; return this;}, json(data) {this.data=data;}};
          await handler({body:JSON.parse(options.body)}, res);
          websiteReply = {code:res.code, data:res.data};
          return Response.json(res.data, {status:res.code});
        },
      };
      const pending = submitHealthCheckQuote(body, browser);
      const inFlight = {status:'held', submissionId};
      assert.deepEqual(await submitHealthCheckQuote(body, browser), inFlight);
      const expected = failMail === owner ? inFlight : {status:'saved', submissionId};
      assert.deepEqual(await pending, expected);
      assert.deepEqual(readHealthCheckAttempt(browser.storage), expected);
      assert.deepEqual(await submitHealthCheckQuote(body, browser), expected);
      assert.equal(conversions, failMail === owner ? 0 : 1);
      assert.deepEqual(JSON.parse(values.get('feh_hc_attempt')), {submissionId, inFlight:true});
      if (failMail === owner) {
        assert.deepEqual(websiteReply, {code:500, data:{submissionId,
          error:`We saved your enquiry but could not confirm the notification. Please call us and quote ${submissionId}.`}});
        assert.deepEqual(events, ['/api/health-check/quote', owner]);
        assert.deepEqual(await readWebsiteState(submissionId), [
          {owner_email_status:'failed', visitor_email_status:'pending', crm_status:'pending'},
        ]);
        await crm.verifyAbsent(submissionId);
        console.log('# Dedicated native route owner failure held without visitor mail or CRM');
        continue;
      }
      assert.deepEqual(websiteReply, {code:201, data:{ok:true, submissionId, created:true}});
      const confirmed = mode === 'confirmed';
      const rejected = denied.includes(mode);
      const finish = mode === 'disconnect' ? 'disconnected' : mode === 'rollback' ? 'ROLLBACK' : 'COMMIT';
      assert.deepEqual(events, ['/api/health-check/quote', owner, visitor, 'transport', 'socket',
        ...(rejected ? ['ineligible'] : ['eligible', 'BEGIN', 'SELECT', finish]),
        'closed', confirmed ? 201 : 503], mode);
      const held = {owner_email_status:'sent', visitor_email_status:failMail === visitor ? 'failed' : 'sent',
        crm_status:'uncertain'};
      assert.deepEqual(before, [held]);
      assert.deepEqual(await readWebsiteState(submissionId), [{...held, crm_status:confirmed ? 'sent' : 'uncertain'}]);
      assert.equal(payload.submissionId, submissionId);
      assert.deepEqual(payload.businessAnswers, answers);
      assert.equal(payload.smsConsent, null);
      if (!confirmed) assert.deepEqual(responseBody, {error:'receipt_unavailable'});
      if (!confirmed && mode !== 'lost-commit') {
        await crm.verifyAbsent(submissionId);
      } else {
        const leadId = await crm.verifyLead({...body, submissionId, businessAnswers:answers});
        // Reconstruct from the committed website row without resubmitting the enquiry.
        const rows = await globalThis.fixtureDb.select().from(enquiries).where(eq(enquiries.submissionId, submissionId));
        assert.equal(rows.length, 1);
        const reconstructed = enquiryRowToCrmPayload(rows[0]);
        assert.deepEqual(reconstructed, payload);
        assert.deepEqual(await crm.inspectReceipt(reconstructed), {matches:true, linked:true, audits:1});
        if (confirmed) assert.deepEqual(responseBody, {version:1, submissionId, outcome:'created', leadId});
      }
      if (failMail === visitor) {
        assert.deepEqual(await readWebsiteState(submissionId), [held]);
        console.log('# Visitor failure and lost commit reply reconciled from MySQL without clearing either status');
      }
      console.log('# Dedicated native route ' + mode + ' verified with one website POST and one CRM attempt');
    }
  } finally {
    openClient = undefined;
    hooks.deregister();
  }
}
