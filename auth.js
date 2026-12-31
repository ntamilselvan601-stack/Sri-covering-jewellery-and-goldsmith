/**
 * Sri Covering Jewellery — Users Database Google Sheet Authentication (auth.js)
 *
 * Verifies Email and Password directly against the "Users Database" Google Sheet
 * (Email and Password columns) through the deployed Google Apps Script Web App.
 * No Firebase, Gmail, or social login services are used.
 */
(function () {
  'use strict';

  var CFG = window.SHOP_CONFIG || {};
  var SESSION_KEY = 'scj_auth_session';
  var MIN_PASSWORD_LEN = 8;

  var ALLOWED_REDIRECTS = {
    'index.html': './index.html',
    './index.html': './index.html',
    'goldsmith.html': './goldsmith.html',
    './goldsmith.html': './goldsmith.html',
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeEmail(raw) {
    return String(raw || '').trim().toLowerCase();
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }

  function getAuthScriptUrl() {
    var dedicated = String(CFG.USERS_SCRIPT_URL || '').trim();
    if (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(dedicated)) {
      return dedicated;
    }
    var shared = String(CFG.SCRIPT_URL || '').trim();
    if (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(shared)) {
      return shared;
    }
    return '';
  }

  function getSafeNextUrl() {
    try {
      var params = new URLSearchParams(window.location.search);
      var next = String(params.get('next') || '').trim();
      return ALLOWED_REDIRECTS[next] || './index.html';
    } catch (_e) {
      return './index.html';
    }
  }

  /* ------------------------------------------------------------------------
     Session (sessionStorage — cleared when tab closes; never stores password)
     ------------------------------------------------------------------------ */
  function getSession() {
    try {
      var raw = window.sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.email !== 'string' || !parsed.email) return null;
      return parsed;
    } catch (_e) {
      return null;
    }
  }

  function setSession(email) {
    var session = {
      email: normalizeEmail(email),
      signedInAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function clearSession() {
    window.sessionStorage.removeItem(SESSION_KEY);
  }

  /* ------------------------------------------------------------------------
     Google Apps Script Requests (Users Database Sheet)
     ------------------------------------------------------------------------ */
  function postAuthAction(payload) {
    var url = getAuthScriptUrl();
    if (!url) {
      return Promise.reject(
        new Error(
          'Users Database sheet endpoint is not connected yet. Deploy Code.gs as a Web App and paste its /exec URL into config.js (USERS_SCRIPT_URL or SCRIPT_URL).'
        )
      );
    }

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        if (!res.ok) {
          throw new Error('Could not reach the Users Database sheet. Please try again.');
        }
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok) {
          throw new Error(
            (data && data.error) || 'Invalid email or password.'
          );
        }
        var verifiedEmail = (data.user && data.user.email) || payload.email;
        return setSession(verifiedEmail);
      });
  }

  function signInWithSheet(email, password) {
    return postAuthAction({
      action: 'loginUser',
      email: email,
      password: password,
    });
  }

  function registerWithSheet(email, password) {
    return postAuthAction({
      action: 'registerUser',
      email: email,
      password: password,
    });
  }

  /* ------------------------------------------------------------------------
     Header Account Slot (index.html & goldsmith.html)
     ------------------------------------------------------------------------ */
  function getShortHandle(email) {
    var local = String(email || '').split('@')[0] || 'Account';
    return local.length > 14 ? local.slice(0, 12) + '…' : local;
  }

  function renderHeaderAuth() {
    var slots = document.querySelectorAll('[data-auth-slot]');
    if (!slots.length) return;

    var session = getSession();
    var page = document.body.getAttribute('data-page');
    var nextParam = page === 'goldsmith' ? '?next=goldsmith.html' : '';

    slots.forEach(function (slot) {
      if (session) {
        slot.innerHTML =
          '<div class="header-auth-user">' +
            '<span class="header-auth-email" title="' + esc(session.email) + '">' +
              esc(getShortHandle(session.email)) +
            '</span>' +
            '<button type="button" class="header-signout-btn" data-sign-out>Sign Out</button>' +
          '</div>';
      } else {
        slot.innerHTML =
          '<a href="./login.html' + nextParam + '" class="header-auth-link">Sign In</a>';
      }
    });
  }

  /* ------------------------------------------------------------------------
     Login Page UI (login.html)
     ------------------------------------------------------------------------ */
  var EYE_OPEN_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>' +
      '<circle cx="12" cy="12" r="3"></circle>' +
    '</svg>';

  var EYE_OFF_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>' +
      '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>' +
      '<line x1="1" y1="1" x2="23" y2="23"></line>' +
    '</svg>';

  function bindLoginPage() {
    var mode = 'signin';
    var nextUrl = getSafeNextUrl();

    var signedInView = document.querySelector('[data-auth-signed-in]');
    var formsWrap = document.querySelector('[data-auth-forms-wrap]');
    var signedInEmail = document.querySelector('[data-signed-in-email]');
    var signedInInitial = document.querySelector('[data-signed-in-initial]');
    var continueLink = document.querySelector('[data-continue-link]');

    var tabSignIn = document.querySelector('[data-auth-tab="signin"]');
    var tabSignUp = document.querySelector('[data-auth-tab="signup"]');
    var headingEl = document.querySelector('[data-auth-heading]');
    var subEl = document.querySelector('[data-auth-sub]');

    var form = document.querySelector('[data-auth-form]');
    var emailInput = document.querySelector('#auth-email');
    var passwordInput = document.querySelector('#auth-password');
    var confirmGroup = document.querySelector('[data-confirm-group]');
    var confirmInput = document.querySelector('#auth-confirm');
    var passwordHint = document.querySelector('[data-password-hint]');
    var errorEl = document.querySelector('[data-auth-error]');
    var successEl = document.querySelector('[data-auth-success]');
    var submitBtn = document.querySelector('[data-auth-submit]');

    if (!form) return;

    function showError(msg) {
      if (!errorEl) return;
      if (successEl) successEl.hidden = true;
      errorEl.textContent = msg;
      errorEl.hidden = false;
    }

    function clearMessages() {
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      if (successEl) {
        successEl.hidden = true;
        successEl.textContent = '';
      }
    }

    function setMode(nextMode) {
      mode = nextMode === 'signup' ? 'signup' : 'signin';
      var isSignUp = mode === 'signup';

      if (tabSignIn) {
        tabSignIn.classList.toggle('is-active', !isSignUp);
        tabSignIn.setAttribute('aria-selected', String(!isSignUp));
      }
      if (tabSignUp) {
        tabSignUp.classList.toggle('is-active', isSignUp);
        tabSignUp.setAttribute('aria-selected', String(isSignUp));
      }
      if (headingEl) {
        headingEl.textContent = isSignUp ? 'Create Account' : 'Sign In';
      }
      if (subEl) {
        subEl.textContent = isSignUp
          ? 'Register your email and password in the Users Database sheet.'
          : 'Sign in with your email and password from the Users Database sheet.';
      }
      if (confirmGroup) confirmGroup.hidden = !isSignUp;
      if (confirmInput) {
        confirmInput.required = isSignUp;
        if (!isSignUp) confirmInput.value = '';
      }
      if (passwordInput) {
        passwordInput.setAttribute('autocomplete', isSignUp ? 'new-password' : 'current-password');
        passwordInput.placeholder = isSignUp ? 'Minimum 8 characters' : 'Enter your password';
      }
      if (passwordHint) passwordHint.hidden = !isSignUp;
      if (submitBtn) submitBtn.textContent = isSignUp ? 'Create Account' : 'Sign In';
      clearMessages();
    }

    function syncSessionView() {
      var session = getSession();
      if (session) {
        if (signedInEmail) signedInEmail.textContent = session.email;
        if (signedInInitial) {
          signedInInitial.textContent = String(session.email).charAt(0).toUpperCase();
        }
        if (continueLink) continueLink.setAttribute('href', nextUrl);
        if (signedInView) signedInView.hidden = false;
        if (formsWrap) formsWrap.hidden = true;
      } else {
        if (signedInView) signedInView.hidden = true;
        if (formsWrap) formsWrap.hidden = false;
      }
    }

    if (tabSignIn) {
      tabSignIn.addEventListener('click', function () {
        setMode('signin');
      });
    }
    if (tabSignUp) {
      tabSignUp.addEventListener('click', function () {
        setMode('signup');
      });
    }

    document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-toggle-password');
        var input = targetId ? document.getElementById(targetId) : null;
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.innerHTML = show ? EYE_OFF_SVG : EYE_OPEN_SVG;
      });
    });

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      clearMessages();

      var email = normalizeEmail(emailInput ? emailInput.value : '');
      var password = passwordInput ? passwordInput.value : '';
      var confirm = confirmInput ? confirmInput.value : '';

      if (!email) {
        showError('Please enter your email address.');
        if (emailInput) emailInput.focus();
        return;
      }
      if (!isValidEmail(email)) {
        showError('Please enter a valid email address.');
        if (emailInput) emailInput.focus();
        return;
      }
      if (!password) {
        showError('Please enter your password.');
        if (passwordInput) passwordInput.focus();
        return;
      }
      if (mode === 'signup') {
        if (password.length < MIN_PASSWORD_LEN) {
          showError('Password must be at least ' + MIN_PASSWORD_LEN + ' characters.');
          if (passwordInput) passwordInput.focus();
          return;
        }
        if (password !== confirm) {
          showError('Passwords do not match.');
          if (confirmInput) confirmInput.focus();
          return;
        }
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = mode === 'signup' ? 'Creating account...' : 'Verifying...';
      }

      var action = mode === 'signup'
        ? registerWithSheet(email, password)
        : signInWithSheet(email, password);

      action
        .then(function () {
          if (successEl) {
            successEl.textContent = mode === 'signup'
              ? 'Account created. Redirecting...'
              : 'Signed in. Redirecting...';
            successEl.hidden = false;
          }
          renderHeaderAuth();
          window.setTimeout(function () {
            window.location.href = nextUrl;
          }, 350);
        })
        .catch(function (err) {
          showError(
            err && err.message ? err.message : 'Unable to verify credentials. Please try again.'
          );
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = mode === 'signup' ? 'Create Account' : 'Sign In';
          }
        });
    });

    document.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('[data-sign-out]')) {
        clearSession();
        form.reset();
        setMode('signin');
        syncSessionView();
        renderHeaderAuth();
      }
    });

    setMode('signin');
    syncSessionView();
  }

  function bindGlobalSignOut() {
    document.addEventListener('click', function (ev) {
      if (document.body.getAttribute('data-page') === 'login') return;
      if (ev.target && ev.target.closest && ev.target.closest('[data-sign-out]')) {
        clearSession();
        renderHeaderAuth();
      }
    });
  }

  function init() {
    renderHeaderAuth();
    bindGlobalSignOut();
    if (document.body.getAttribute('data-page') === 'login') {
      bindLoginPage();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
