import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { wireHealthCheck } from './wire-health-check.mjs';

assert.deepEqual(Object.keys(process.env), []);
globalThis.fetch = () => assert.fail('Unexpected transport');
process.env.NOTIFICATION_RECIPIENT_EMAIL = 'owner@example.invalid';
export const events = [];
let row;
const sharedStore = {
  saveEnquiry: async input => {
    events.push('shared store');
    return {ok:true, created:true, row:{...input, ownerEmailStatus:'pending', visitorEmailStatus:'pending', crmStatus:'pending'}};
  },
  updateDeliveryStatus: async () => ({ok:true}),
  enquiryRowToCrmPayload: value => value,
};
const database = {
  execute: async ({parts, values}) => {
    const columns = parts.join('?').match(/INSERT IGNORE INTO enquiries \(([\s\S]*?)\) VALUES/)[1]
      .split(',').map(name => name.trim().replace(/_([a-z])/g, (_,c) => c.toUpperCase()));
    assert.ok(columns.includes('businessAnswers'));
    const data = [...values.slice(0,-1), 'pending', 'pending', values.at(-1)];
    assert.equal(columns.length, data.length);
    if (row && row.submissionId === values[0]) {
      events.push('existing dedicated row');
      return [{affectedRows:0}];
    }
    row = Object.fromEntries(columns.map((column, index) => [column, data[index]]));
    events.push('dedicated store');
    return [{affectedRows:1}];
  },
  select: () => ({from: table => {
    assert.equal(table.businessAnswers, 'business_answers');
    return {where: async () => [row]};
  }}),
  update: () => ({set: changes => ({where: async () => Object.assign(row, changes)})}),
};

const messages = [];
globalThis.stageFixture = {sharedStore, database, mail: message => {
  messages.push(message);
  events.push(message.to);
}};
const mocks = new Map([
  ['@/server/email.js', 'export const sendEmail = globalThis.stageFixture.mail'],
  ['@/lib/phone.js', 'export const TEL1="fixture", TEL1_HREF="fixture"'],
  ['@/server/lib/enquiry-store.js', 'export const {saveEnquiry,updateDeliveryStatus,enquiryRowToCrmPayload}=globalThis.stageFixture.sharedStore'],
  ['@/server/lib/crm-client.js', 'export const deliverToCrm=async()=>({ok:true,endpointAbsent:true})'],
  ['../db/client.js', 'export const db=globalThis.stageFixture.database'],
  ['drizzle-orm', 'export const eq=(...args)=>args, sql=(parts,...values)=>({parts,values})'],
  ['drizzle-orm/mysql-core', `
    const col = name => { const x={name}; for(const f of ['primaryKey','autoincrement','notNull','unique','default','defaultNow','onUpdateNow']) x[f]=()=>x; return x; };
    export const int=col,varchar=col,text=col,timestamp=col,index=col,uniqueIndex=col;
    export const mysqlTable=(_,fields)=>Object.fromEntries(Object.entries(fields).map(([key,c])=>[key,c.name]));
  `],
]);
registerHooks({resolve(name, context, next) {
  if (mocks.has(name)) return {shortCircuit:true,url:'data:text/javascript,' + encodeURIComponent(mocks.get(name))};
  let path;
  if (name.startsWith('@/')) path = resolve('src',name.slice(2));
  else if (name.startsWith('.') && name.endsWith('.js') && context.parentURL?.startsWith('file:')) {
    path = fileURLToPath(new URL(name,context.parentURL));
  }
  if (path && existsSync(path.replace(/\.js$/,'.ts'))) return {shortCircuit:true,url:pathToFileURL(path.replace(/\.js$/,'.ts')).href};
  return next(name,context);
}});

const entry = 'import quote__post from "./api/quote/POST";\napp.post("/api/quote", quote__post);';
const form = "const body={source:'health-check-form'}; fetch('/api/quote', {})";
const wired = wireHealthCheck(entry, form);
const routes = new Map();
globalThis.app = {post(path, handler) {routes.set(path, handler);}};
const server = pathToFileURL(resolve('src/server') + '/');
const importsResolved = wired.entry.replace(/from "([^"]+)"/g, (_, p) => 'from "' + new URL(p+'.ts', server) + '"');
await import('data:text/javascript,' + encodeURIComponent(importsResolved));
assert.equal(routes.size, 2);
const answers = {postcode:'TEST', energyType:'fixture', contractEnd:'fixture date', annualSpend:'fixture band'};
const base = {businessName:'Example &copy; Workshop', contactName:'Fictional &amp; Contact', email:'visitor@example.invalid'};
for (const [path,store,tail] of [['/api/quote','shared store','401'], ['/api/health-check/quote','dedicated store','402']]) {
  events.length=0;
  messages.length=0;
  const id='00000000-0000-4000-8000-000000000'+tail;
  const res = {status(n){this.code=n;return this;}, json(body){this.body=body;return this;}};
  await routes.get(path)({body:{...base,...answers,submissionId:id}},res);
  assert.equal(res.code,201);
  assert.equal(res.body.submissionId,id);
  assert.deepEqual(events,[store,'owner@example.invalid','visitor@example.invalid']);
  if(path==='/api/quote') assert.equal(row,undefined);
  else {
    const [owner, visitor] = messages;
    for (const message of [owner, visitor]) {
      assert.ok(message.html.includes('Example &amp;copy; Workshop'), 'business name must render literally');
      assert.ok(message.html.includes('Fictional &amp;amp; Contact'), 'contact name must render literally');
      assert.ok(message.text.includes(base.businessName));
      assert.ok(message.text.includes(base.contactName));
    }
    assert.deepEqual(JSON.parse(row.businessAnswers), answers);
    assert.equal(row.crmStatus,'pending');
    assert.equal(row.smsConsent,null);
  }
}
console.log('PASS independent route imports, shared email order, dedicated store, four answers and disabled CRM');

const submitted = {...base, ...answers, submissionId:row.submissionId};
// The server generates a new timestamp for each request, including exact repeats.
row.submittedAt = '2025-01-01T00:00:00.000Z';
const expected = structuredClone(row);
for (const [changes, expectedStatus] of [
  [{},201],
  [{email:'changed@example.invalid'},409],
  [{message:'changed fictional message'},409],
  [{smsConsent:'no'},409],
  [{annualSpend:'different fixture band'},409],
]) {
  events.length=0;
  const res = {status(n){this.code=n;return this;}, json(body){this.body=body;return this;}};
  await routes.get('/api/health-check/quote')({body:{...submitted,...changes}},res);
  assert.equal(res.code, expectedStatus);
  assert.equal(res.body.submissionId, submitted.submissionId);
  if (expectedStatus === 201) assert.equal(res.body.created,false);
  else assert.deepEqual(Object.keys(res.body).sort(), ['error','submissionId']);
  assert.deepEqual(events,['existing dedicated row']);
  assert.deepEqual(row,expected);
}
console.log('PASS exact repeat after time advanced and four conflicting repeats, original row and email counts preserved');

for (const [index, attribution] of [
  {utmMedium:'fixture-medium'},
  {utmCampaign:'fixture-campaign'},
  {utmMedium:'fixture-medium', utmCampaign:'fixture-campaign'},
].entries()) {
  const submissionId = '00000000-0000-4000-8000-00000000041' + index;
  const res = {status(n){this.code=n;return this;}, json(body){this.body=body;return this;}};
  events.length = 0;
  messages.length = 0;
  await routes.get('/api/health-check/quote')({body:{...base, ...answers, ...attribution, submissionId}}, res);
  assert.equal(res.code, 201);
  assert.equal(res.body.submissionId, submissionId);
  assert.deepEqual(events, ['dedicated store', 'owner@example.invalid', 'visitor@example.invalid']);
  const [owner] = messages;
  for (const marker of Object.values(attribution)) {
    assert.ok(owner.html.includes(marker), 'owner HTML missing ' + marker);
    assert.ok(owner.text.includes(marker), 'owner plain text missing ' + marker);
  }
}
console.log('PASS medium and campaign attribution in both owner email formats');

// Exercise the generated factory in the offline CI job without a database driver.
const {createHealthCheckHandler} = await import(new URL('./api/health-check/POST.ts', server));
const endpoint = 'https://fixture.invalid/api/website-enquiries';
const submissionId = '00000000-0000-4000-8000-000000000420';
const handler = createHealthCheckHandler({
  endpoint, approvedEndpoint:endpoint, key:'synthetic-local-receipt-fixture-only', now:Date.now,
  async transport() { events.push('unexpected transport'); throw Error('No transport expected'); },
}, async () => ({
  async beginTransaction() { events.push('begin'); },
  async execute(sql, args) {
    assert.match(sql, /SET crm_status = 'uncertain'/);
    assert.deepEqual(args, [submissionId]);
    events.push('claim');
    return [{affectedRows:1}, []];
  },
  async commit() {
    row.crmStatus = 'uncertain';
    events.push('commit');
    throw Error('Synthetic lost claim acknowledgement');
  },
  destroy() { events.push('close'); },
}));
for (const created of [true, false]) {
  events.length = 0;
  const res = {status(n){this.code=n;return this;}, json(body){this.body=body;return this;}};
  await handler({body:{...base, ...answers, submissionId}}, res);
  assert.equal(res.code, 201);
  assert.deepEqual(res.body, {ok:true, submissionId, created});
  assert.equal(row.crmStatus, 'uncertain');
  assert.deepEqual(events, created
    ? ['dedicated store','owner@example.invalid','visitor@example.invalid','begin','claim','commit','close']
    : ['existing dedicated row']);
}
console.log('PASS lost claim acknowledgement holds CRM transport and repeat delivery');

// The email helper must not clear an uncertain claim, mark it sent or reset mail.
const store = await import(new URL('./lib/health-check-store.ts', server));
assert.equal(row.crmStatus, 'uncertain');
const heldRow = structuredClone(row);
for (const [column, status] of [
  ['crmStatus', 'pending'], ['crmStatus', 'sent'], ['crmStatus', 'failed'],
  ['ownerEmailStatus', 'pending'], ['visitorEmailStatus', 'uncertain'],
]) {
  assert.deepEqual(await store.updateDeliveryStatus(submissionId, column, status),
    {ok:false, code:'invalid_email_update'});
  assert.deepEqual(row, heldRow);
}
assert.equal('getPendingOnlyCrmEnquiries' in store, false);
console.log('PASS dedicated email updates cannot change CRM state or reset mail, no bulk pending selector');
