// Plain timers, the way a small app does it.
const { load, save } = require('./store.js');

const DAY = 24 * 60 * 60 * 1000;

function scheduleUser(user) {
  if (!user.reminderSentAt) {
    setTimeout(() => sendReminder(user.email), user.signedUpAt + 12 * DAY - Date.now());
  }
  if (Date.now() < user.trialEndsAt) {
    setTimeout(() => console.log(`trial ended: ${user.email}`), user.trialEndsAt - Date.now());
  }
}

function sendReminder(email) {
  const data = load();
  const user = data.users[email];
  if (!user || user.reminderSentAt) return;
  user.reminderSentAt = new Date().toISOString();
  save(data);
  console.log(`reminder email to ${email}: your trial ends in 2 days`);
}

// Every night at 03:00, local time.
function scheduleNightly() {
  const next = new Date();
  next.setHours(3, 0, 0, 0);
  if (next <= Date.now()) next.setDate(next.getDate() + 1);
  setTimeout(() => {
    const users = Object.values(load().users);
    const expired = users.filter((u) => Date.now() >= u.trialEndsAt).length;
    console.log(`nightly job: ${users.length} users checked, ${expired} expired`);
    scheduleNightly();
  }, next - Date.now());
}

module.exports = { scheduleUser, scheduleNightly, DAY };
