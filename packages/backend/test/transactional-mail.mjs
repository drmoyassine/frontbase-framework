import assert from 'node:assert/strict';
import { createTeamMail, createTransactionalMail } from '../dist/api/email/transactional.js';

const options = { baseUrl: 'https://frontbase.example', adminPath: '/frontbase-admin/reset-password' };
const to = 'admin@example.com';
const from = 'sender@example.com';
const messages = [];
const requests = [];
const env = {
    FRONTBASE_EMAIL: { async send(message) { messages.push(message); } },
    FRONTBASE_MAIL_FROM: from,
    RESEND_API_KEY: 'synthetic-resend',
    RESEND_FROM: from,
};
const capture = async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init.headers), redirect: init.redirect, body: JSON.parse(init.body) });
    return Response.json({ id: 'synthetic-id' });
};

const native = createTransactionalMail(env, options, capture);
await native.passwordResetDelivery(to, 'synthetic & token');
await native.accountMail.verifyAddress(to, '<synthetic>');
await native.accountMail.notifyOldAddress(to);
assert.equal(requests.length, 0, 'native binding takes precedence over Resend');
assert.deepEqual(messages.map(({ from, to }) => [from, to]), [[from, to], [from, to], [from, to]]);
assert.equal(new URL(messages[0].text.split(' ').at(-1)).searchParams.get('token'), 'synthetic & token');
assert.match(messages[0].html, /frontbase-admin\/reset-password\?/);
assert.match(messages[1].html, /&lt;synthetic&gt;/);

const customEnv = {
    ...env,
    FRONTBASE_MAIL_API_URL: 'https://mail.example/send',
    FRONTBASE_MAIL_API_TOKEN: 'synthetic-custom',
};
await createTransactionalMail(customEnv, options, capture).accountMail.verifyAddress(to, '123456');
assert.equal(messages.length, 3, 'explicit custom API supersedes the native binding');
assert.equal(requests.length, 1);
assert.equal(requests[0].url, 'https://mail.example/send');
assert.equal(requests[0].headers.get('authorization'), 'Bearer synthetic-custom');
assert.equal(requests[0].body.to, to);
assert.equal(requests[0].body.from, from);
assert.match(requests[0].body.text, /123456/);

let attempts = 0;
const redirect = createTransactionalMail(customEnv, options, async (_url, init) => {
    attempts++;
    assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 307, headers: { location: 'https://other.example/' } });
});
await assert.rejects(redirect.passwordResetDelivery(to, 'synthetic'), /account_mail_delivery_failed/);
assert.equal(attempts, 1);
assert.equal(messages.length, 3, 'provider failure does not switch transports');

for (const invalid of [
    { FRONTBASE_MAIL_API_TOKEN: '' },
    { FRONTBASE_MAIL_API_URL: 'http://mail.example/send' },
    { FRONTBASE_MAIL_API_URL: 'https://127.0.0.1/send' },
    { FRONTBASE_MAIL_API_URL: 'https://mail.example/send?key=secret' },
]) assert.deepEqual(createTransactionalMail({ ...customEnv, ...invalid }, options, capture), {});

assert.deepEqual(createTransactionalMail({}, options, capture), {});
const resend = createTransactionalMail({ RESEND_API_KEY: env.RESEND_API_KEY }, options, capture);
assert.equal(resend.accountMail, undefined);
await resend.passwordResetDelivery(to, 'synthetic');
assert.equal(requests[1].url, 'https://api.resend.com/emails');
assert.deepEqual(requests[1].body.to, [to]);
assert.match(requests[1].body.from, /onboarding@resend.dev/);
console.log('transactional-mail: provider precedence, host-owned links, no redirect or failure fallback, invalid configuration, and Resend compatibility PASS');

const origin = options.baseUrl;
const invitation = { to, subject: 'Private invitation', text: 'synthetic-only', html: '<p>synthetic-only</p>' };
const enabled = { ...env, FRONTBASE_TEAM_EMAIL: '1' };
const allowed = { ...enabled, FRONTBASE_MAIL_RECIPIENTS: 'any' };
const mailgun = {
    ...allowed, FRONTBASE_MAIL_PROVIDER: 'mailgun', MAILGUN_API_KEY: 'synthetic-mailgun', MAILGUN_DOMAIN: 'mail.example.com',
};
for (const [host, provider, status] of [
    [{}, 'none', 'unconfigured'],
    [{ ...allowed, FRONTBASE_MAIL_PROVIDER: 'do-not-echo' }, 'none', 'invalid'],
    [env, 'cloudflare', 'restricted'],
    [enabled, 'cloudflare', 'restricted'],
    [{ ...allowed, FRONTBASE_TEAM_EMAIL: undefined }, 'cloudflare', 'disabled'],
    [{ ...customEnv, FRONTBASE_TEAM_EMAIL: '1', FRONTBASE_MAIL_RECIPIENTS: 'restricted' }, 'custom', 'restricted'],
    [{ ...customEnv, FRONTBASE_TEAM_EMAIL: '1', FRONTBASE_MAIL_API_URL: 'https://127.0.0.1/' }, 'custom', 'invalid'],
    [{ ...allowed, FRONTBASE_MAIL_PROVIDER: 'resend', RESEND_FROM: '' }, 'resend', 'invalid'],
    [{ ...allowed, FRONTBASE_MAIL_PROVIDER: 'resend', RESEND_API_KEY: undefined }, 'resend', 'invalid'],
    [{ ...allowed, FRONTBASE_MAIL_PROVIDER: 'custom' }, 'custom', 'invalid'],
    [{ ...allowed, FRONTBASE_MAIL_PROVIDER: 'cloudflare', FRONTBASE_EMAIL: {} }, 'cloudflare', 'invalid'],
]) assert.deepEqual(createTeamMail(host, origin, capture), { provider, status });
for (const host of [
    { MAILGUN_API_KEY: '' }, { MAILGUN_API_KEY: 'key\nheader' }, { MAILGUN_DOMAIN: '../../route' },
    { MAILGUN_DOMAIN: 'host.example?bad' }, { MAILGUN_DOMAIN: '.empty.example' }, { MAILGUN_REGION: 'invalid' },
    { FRONTBASE_MAIL_FROM: 'from@example.com\r\nbcc:leak@example.com' },
]) {
    assert.deepEqual(createTeamMail({ ...mailgun, ...host }, origin, capture), { provider: 'mailgun', status: 'invalid' });
    assert.deepEqual(createTransactionalMail({ ...mailgun, ...host }, options, capture), {}, 'never select a different provider');
}
for (const unsafe of [undefined, '', 'http://example.com', 'https://user@example.com', origin + '/path', origin + '?x=1']) {
    assert.equal(createTeamMail(allowed, unsafe, capture).status, 'invalid');
}
const team = createTeamMail(allowed, origin, capture);
assert.deepEqual(JSON.parse(JSON.stringify(team)), { provider: 'cloudflare', status: 'configured' });
await assert.rejects(team.send({ ...invitation, to: to + ',extra@example.com' }), /invalid_team_email/);
await assert.rejects(team.send({ ...invitation, subject: 'Invite\nBcc: extra@example.com' }), /invalid_team_email/);
await team.send(invitation);
assert.deepEqual(messages[3], { ...invitation, from });
await createTeamMail({ ...customEnv, FRONTBASE_TEAM_EMAIL: '1' }, origin, capture).send(invitation);
assert.deepEqual(requests[2].body, { ...invitation, from });
await createTeamMail({ ...customEnv, FRONTBASE_TEAM_EMAIL: '1', FRONTBASE_MAIL_PROVIDER: 'resend' }, origin, capture).send(invitation);
assert.equal(requests[3].url, 'https://api.resend.com/emails');
assert.equal(requests[3].redirect, 'manual');

for (const [region, domain] of [[undefined, 'api.mailgun.net'], ['eu', 'api.eu.mailgun.net']]) {
    let request;
    const adapter = async (url, init) => {
        request = new Request(url, init);
        return Response.json({ id: 'synthetic-id' });
    };
    const host = { ...mailgun, MAILGUN_REGION: region };
    const selected = createTeamMail(host, origin, adapter);
    assert.deepEqual(JSON.parse(JSON.stringify(selected)), { provider: 'mailgun', status: 'configured' });
    await selected.send(invitation);
    assert.equal(request.url, 'https://' + domain + '/v3/mail.example.com/messages');
    assert.equal(request.redirect, 'manual');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('Authorization'), 'Basic ' + btoa('api:synthetic-mailgun'));
    assert.match(request.headers.get('Content-Type'), /^multipart\/form-data; boundary=/);
    assert.deepEqual(Object.fromEntries(await request.formData()), {
        ...invitation, from, 'o:tracking': 'no', 'o:tracking-clicks': 'no', 'o:tracking-opens': 'no',
    });
    await createTransactionalMail(host, options, adapter).passwordResetDelivery(to, 'synthetic');
    assert.match((await request.formData()).get('text'), /reset-password/);
}
let attempted = false;
const single = createTransactionalMail(mailgun, options, async () => { attempted = true; return Response.json({}); });
await assert.rejects(single.passwordResetDelivery(to + ',other@example.com', 'synthetic'), /account_mail_delivery_failed/);
await assert.rejects(single.inquiryMail({ ...invitation, subject: 'Invite\r\nBcc: other@example.com' }), /account_mail_delivery_failed/);
assert.equal(attempted, false);
for (const status of [307, 401, 429, 503]) {
    let calls = 0;
    const fail = async () => {
        ++calls;
        return new Response('sensitive response', { status, headers: { location: 'https://other.example.com/' } });
    };
    await assert.rejects(createTeamMail(mailgun, origin, fail).send(invitation), { message: 'account_mail_delivery_failed' });
    assert.equal(calls, 1);
}
assert.equal(messages.length, 4, 'no delivery fallback to Cloudflare');
assert.equal(requests.length, 4, 'no unexpected calls');
console.log('transactional-mail: TM-4 opt-in, provider status, restricted recipients, single destination, regional Mailgun, failure handling PASS');
