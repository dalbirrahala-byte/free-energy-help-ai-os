// Loaded only by the Unix-socket native fixture. No registered routes or real mail.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {submitHealthCheckQuote} from '../website-enquiry-intake/airo/homepage-attempt.mjs';

export async function verifyDedicatedRoute({draft, owner, visitor, crm, openFresh, readWebsiteState, setEmail}) {
  const root = pathToFileURL(draft + '/');
  const src = new URL('src/', root);
  // Resolve the generated Airo imports without replacing the handoff or either
  // transaction store. The parent supplies the disposable DB and mail aliases.
  const hooks = registerHooks({resolve(name, context, next) {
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
    const {createWebsitePost} = await import(new URL('frontend/src/lib/website-enquiries/createWebsitePost.ts', root));
    const endpoint = 'https://fixture.invalid/api/website-enquiries';
    const key = 'synthetic-dedicated-route-fixture-only';
    const now = () => 1800000000000;
    const answers = {postcode:'AA1 1AA', energyType:'both', contractEnd:'fixture date', annualSpend:'fixture band'};
    for (const [index, mode] of ['confirmed', 'lost-commit', 'rollback'].entries()) {
      const submissionId = '00000000-0000-4000-8000-00000000736' + index;
      const body = {source:'health-check-form', businessName:'Synthetic dedicated ' + index,
        contactName:'Fixture contact', email:visitor, sourcePage:'/business-energy-health-check', ...answers};
      const events = [];
      setEmail(message => { events.push(message.to); });
      const receiver = createWebsitePost({key, now, async openFresh() {
        const session = await crm.openIngestor();
        return {
          async query(sql, values) {
            // Use the server's actual command tag, including the negative case.
            const finish = sql === 'COMMIT';
            const result = await session.query(finish && mode === 'rollback' ? 'ROLLBACK' : sql, values);
            events.push(result.command);
            if (finish && mode === 'lost-commit') throw Error('Synthetic COMMIT reply loss');
            return result;
          },
          async end() { await session.end(); events.push('closed'); },
        };
      }});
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
      const browser = {
        storage:{getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v)},
        newId:() => submissionId,
        async post(path, options) {
          events.push(path);
          const res = {status(n) {this.code=n; return this;}, json(data) {this.data=data;}};
          await handler({body:JSON.parse(options.body)}, res);
          return Response.json(res.data, {status:res.code});
        },
      };
      const saved = {status:'saved', submissionId};
      assert.deepEqual(await submitHealthCheckQuote(body, browser), saved);
      assert.deepEqual(await submitHealthCheckQuote(body, browser), saved);
      const confirmed = mode === 'confirmed';
      assert.deepEqual(events, ['/api/health-check/quote', owner, visitor, 'transport', 'BEGIN', 'SELECT',
        mode === 'rollback' ? 'ROLLBACK' : 'COMMIT', 'closed', confirmed ? 201 : 503]);
      const held = {owner_email_status:'sent', visitor_email_status:'sent', crm_status:'uncertain'};
      assert.deepEqual(before, [held]);
      assert.deepEqual(await readWebsiteState(submissionId), [{...held, crm_status:confirmed ? 'sent' : 'uncertain'}]);
      assert.equal(payload.submissionId, submissionId);
      assert.deepEqual(payload.businessAnswers, answers);
      assert.equal(payload.smsConsent, null);
      if (!confirmed) assert.deepEqual(responseBody, {error:'receipt_unavailable'});
      if (mode === 'rollback') {
        await crm.verifyAbsent(submissionId);
      } else {
        const leadId = await crm.verifyLead({...body, submissionId, businessAnswers:answers});
        assert.deepEqual(await crm.inspectReceipt(payload), {matches:true, linked:true, audits:1});
        if (confirmed) assert.deepEqual(responseBody, {version:1, submissionId, outcome:'created', leadId});
      }
      console.log('# Dedicated native route ' + mode + ' verified with one website POST and one CRM attempt');
    }
  } finally {
    hooks.deregister();
  }
}
