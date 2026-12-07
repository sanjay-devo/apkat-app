import { auth } from './config/firebase.js';
import { signIn, verifyAdmin, waitForUser, resendVerification, resetPassword, signOut, authErrorMessage } from './services/auth.js';
import { logActivity } from './services/logs.js';
import { LOG_ACTIONS } from './services/paths.js';
import { toggleTheme, onThemeChange, resolvedTheme } from './services/theme.js';
import { h, replace } from './components/dom.js';
import { icon } from './components/icons.js';
import { notice } from './components/feedback.js';
import { toast } from './components/toast.js';

const form = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const rememberInput = document.getElementById('remember');
const submitBtn = document.getElementById('submit');
const messageHost = document.getElementById('login-message');
const forgotBtn = document.getElementById('forgot');
const themeBtn = document.getElementById('theme-toggle');

const REASONS = {
  unverified: ['Verify your email address before signing in. Check your inbox for the verification link.', 'warning'],
  'not-admin': ['This account is not an authorised administrator.', 'danger'],
  disabled: ['This administrator account is disabled.', 'danger'],
  error: ['Could not verify your access. Check your connection and try again.', 'danger'],
};

function showMessage(text, tone = 'neutral', extra = null) {
  replace(messageHost, notice(h('div', { class: 'stack-sm' }, text, extra), { tone, iconName: tone === 'neutral' ? 'info' : 'alert' }));
  messageHost.hidden = false;
}

function setBusy(busy) {
  submitBtn.disabled = busy;
  submitBtn.classList.toggle('is-busy', busy);
  emailInput.disabled = busy;
  passwordInput.disabled = busy;
}

const setThemeIcon = (t) => replace(themeBtn, icon(t === 'dark' ? 'sun' : 'moon'));
setThemeIcon(resolvedTheme());
onThemeChange(setThemeIcon);
themeBtn.addEventListener('click', toggleTheme);

const reason = new URLSearchParams(window.location.search).get('reason');
if (reason && REASONS[reason]) showMessage(...REASONS[reason]);

// Already signed in as an admin? Go straight to the dashboard.
waitForUser().then(async (user) => {
  if (!user) return;
  try {
    const r = await verifyAdmin(user);
    if (r.ok) window.location.replace('app.html');
    else await signOut();
  } catch { /* stay on login */ }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  messageHost.hidden = true;
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || !password) { showMessage('Enter your email and password.', 'warning'); return; }
  setBusy(true);
  try {
    const user = await signIn(email, password, rememberInput.checked);
    const result = await verifyAdmin(user);
    if (!result.ok) {
      if (result.reason === 'unverified') {
        const resend = h('button', { type: 'button', class: 'link-btn' }, 'Resend verification email');
        resend.addEventListener('click', async () => {
          resend.disabled = true;
          try {
            await resendVerification(user);
            toast('Verification email sent.', { tone: 'success' });
          } catch (err) {
            toast(authErrorMessage(err), { tone: 'danger' });
          } finally {
            await signOut();
          }
        });
        showMessage(REASONS.unverified[0], 'warning', resend);
        setTimeout(() => { if (auth.currentUser) signOut(); }, 60000);
      } else {
        await signOut();
        showMessage(...REASONS[result.reason]);
      }
      return;
    }
    try { await logActivity(LOG_ACTIONS.ADMIN_SIGN_IN, { summary: 'Signed in to the admin dashboard' }); } catch (err) { console.warn('Sign-in log failed', err); }
    window.location.replace('app.html');
  } catch (err) {
    showMessage(authErrorMessage(err), 'danger');
  } finally {
    setBusy(false);
  }
});

forgotBtn.addEventListener('click', async () => {
  const email = emailInput.value.trim();
  if (!email) { showMessage('Enter your email above, then choose “Forgot password?”.', 'warning'); emailInput.focus(); return; }
  forgotBtn.disabled = true;
  try {
    await resetPassword(email);
  } catch (err) {
    if (err?.code === 'auth/invalid-email') { showMessage(authErrorMessage(err), 'danger'); return; }
  } finally {
    forgotBtn.disabled = false;
  }
  // Same message whether or not the account exists (prevents account enumeration).
  showMessage('If an account exists for that email, a password reset link has been sent.', 'neutral');
});
