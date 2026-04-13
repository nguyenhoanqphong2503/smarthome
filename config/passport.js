const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { users, usersByEmail } = require('./db');

passport.use(new GoogleStrategy({
  clientID:     process.env.GOOGLE_CLIENT_ID     || 'YOUR_CLIENT_ID',
  clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'YOUR_CLIENT_SECRET',
  callbackURL:  process.env.GOOGLE_CALLBACK_URL  || 'http://localhost:3000/auth/google/callback',
}, async (accessToken, refreshToken, profile, done) => {
  try {
    const email = profile.emails[0].value.toLowerCase();
    let user = usersByEmail.get(email);
    if (user) {
      user.avatar    = profile.photos[0]?.value || null;
      user.lastLogin = new Date().toISOString();
      return done(null, user);
    }
    // Tạo username từ email
    let baseUsername = email.split('@')[0].replace(/[^a-z0-9_.]/g,'').slice(0,20) || 'user';
    let username = baseUsername;
    let count = 1;
    while (users.has(username)) username = baseUsername + count++;

    const newUser = {
      id:        'usr_' + Date.now(),
      username,
      email,
      name:      profile.displayName,
      password:  null,
      role:      'user',
      avatar:    profile.photos[0]?.value || null,
      provider:  'google',
      googleId:  profile.id,
      createdAt: new Date().toISOString(),
      lastLogin: new Date().toISOString(),
      active:    true,
      emailVerified: true
    };
    users.set(username, newUser);
    usersByEmail.set(email, newUser);
    return done(null, newUser);
  } catch (err) { return done(err, null); }
}));

passport.serializeUser((user, done) => done(null, user.username));
passport.deserializeUser((username, done) => done(null, users.get(username)||null));

module.exports = passport;
