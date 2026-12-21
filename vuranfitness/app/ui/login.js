// #/login: centred card, e-mail + password, inline error from the data layer.

import { h } from '../components/dom.js';
import { t } from '../i18n.js';

const draft = { email: '', error: '' };

export function title() {
  return t('login.title');
}

export function chrome() {
  return 'bare';
}

export function render(ctx) {
  const email = h('input', {
    class: 'input__control',
    id: 'login-email',
    type: 'email',
    name: 'email',
    inputmode: 'email',
    autocomplete: 'username',
    autocapitalize: 'none',
    spellcheck: 'false',
    required: true,
    value: draft.email,
    dataset: { fk: 'login-email' },
  });
  const password = h('input', {
    class: 'input__control',
    id: 'login-password',
    type: 'password',
    name: 'password',
    autocomplete: 'current-password',
    required: true,
    dataset: { fk: 'login-password' },
  });
  const error = h('p', { class: 'form-error', id: 'login-error', role: 'alert', hidden: !draft.error }, draft.error);
  const submit = h('button', { type: 'submit', class: 'btn btn--primary btn--block' }, t('login.submit'));

  const setError = (msg) => {
    draft.error = msg;
    error.textContent = msg;
    error.hidden = !msg;
    password.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg) password.setAttribute('aria-describedby', 'login-error');
  };

  const form = h(
    'form',
    {
      class: 'login__form',
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        draft.email = email.value.trim();
        if (!draft.email || !password.value) {
          setError(t('login.missing'));
          (draft.email ? password : email).focus();
          return;
        }
        setError('');
        submit.disabled = true;
        submit.textContent = t('login.busy');
        submit.setAttribute('aria-busy', 'true');
        try {
          const session = await ctx.data.auth.signIn(draft.email, password.value);
          draft.error = '';
          await ctx.afterSignIn(session);
        } catch (err) {
          submit.disabled = false;
          submit.textContent = t('login.submit');
          submit.removeAttribute('aria-busy');
          setError(err?.message || String(err));
          password.select();
          password.focus();
        }
      },
    },
    h('label', { class: 'field', for: 'login-email' }, h('span', { class: 'field__label' }, t('login.email')), h('span', { class: 'input' }, email)),
    h('label', { class: 'field', for: 'login-password' }, h('span', { class: 'field__label' }, t('login.password')), h('span', { class: 'input' }, password)),
    error,
    submit,
  );

  return h(
    'div',
    { class: 'login' },
    h(
      'div',
      { class: 'card login__card' },
      h('div', { class: 'login__brand' }, h('span', { class: 'login__mark', 'aria-hidden': 'true' }), h('span', { class: 'login__word' }, t('app.name'))),
      h('p', { class: 'login__sub' }, t('login.subtitle')),
      form,
    ),
  );
}

export function mounted(el) {
  const first = el.querySelector(draft.email ? '#login-password' : '#login-email');
  if (first && window.matchMedia('(min-width: 900px)').matches) first.focus();
}
