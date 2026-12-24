// A tiny subscription app: 14-day trials, a reminder on day 12, a nightly job.
// It knows nothing about Syzygy.
const http = require('node:http');
const { load, save } = require('./store.js');
const { scheduleUser, scheduleNightly, DAY } = require('./jobs.js');

const PORT = process.env.PORT || 3000;

function account(user) {
  const trial = Date.now() < user.trialEndsAt ? 'active' : 'expired';
  return { email: user.email, trial, trialEndsAt: new Date(user.trialEndsAt).toISOString(), reminderSentAt: user.reminderSentAt };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const reply = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(`${JSON.stringify(body)}\n`);
  };

  if (req.method === 'POST' && url.pathname === '/signup') {
    let text = '';
    for await (const chunk of req) text += chunk;
    const email = (text && JSON.parse(text).email) || url.searchParams.get('email') || 'ada@example.com';
    const data = load();
    const user = { email, signedUpAt: Date.now(), trialEndsAt: Date.now() + 14 * DAY, reminderSentAt: null };
    data.users[email] = user;
    save(data);
    scheduleUser(user);
    console.log(`signup: ${email}, trial ends ${new Date(user.trialEndsAt).toISOString()}`);
    return reply(201, account(user));
  }

  if (req.method === 'GET' && url.pathname === '/account') {
    const users = load().users;
    const user = users[url.searchParams.get('email') ?? Object.keys(users)[0]];
    return user ? reply(200, account(user)) : reply(404, { error: 'no such account' });
  }

  reply(404, { error: 'not found' });
});

server.listen(PORT, () => {
  console.log(`trial-demo on http://localhost:${PORT}`);
  for (const user of Object.values(load().users)) scheduleUser(user);
  scheduleNightly();
});
