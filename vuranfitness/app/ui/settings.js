// #/settings (Ayarlar): sound, rest seconds (edited in Program, summarised and linked here), goals, CSV export,
// sync status, version, sign out.
//
// CSV: semicolon separated with decimal commas and a UTF-8 BOM, so Excel in Turkish opens it as columns.

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { numberField } from '../components/stepper.js';
import { confirmDialog } from '../components/sheet.js';
import { toast, toastError } from '../components/toast.js';
import * as store from '../store.js';
import * as actions from '../actions.js';
import * as audio from '../audio.js';
import { currentSync, updateSync } from './shell.js';
import { t, fmtNum, todayISO } from '../i18n.js';
import { section } from './common.js';

export function title() {
  return t('settings.title');
}

function row(label, control, hint) {
  return h(
    'div',
    { class: 'set-row' },
    h('div', { class: 'set-row__text' }, h('span', { class: 'set-row__label' }, label), hint ? h('span', { class: 'set-row__hint' }, hint) : null),
    h('div', { class: 'set-row__control' }, control),
  );
}

function soundSwitch() {
  const btn = h(
    'button',
    {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': audio.isEnabled() ? 'true' : 'false',
      'aria-label': t('settings.sound'),
      'data-action': 'sound',
      onclick: () => {
        const on = !audio.isEnabled();
        audio.setEnabled(on);
        if (on) audio.unlock();
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
        state.textContent = on ? t('settings.on') : t('settings.off');
        const s = store.get().settings;
        actions.saveSettings({ ...s, sound: on });
      },
    },
    h('span', { class: 'switch__thumb', 'aria-hidden': 'true' }),
  );
  const state = h('span', { class: 'switch__state', 'aria-hidden': 'true' }, audio.isEnabled() ? t('settings.on') : t('settings.off'));
  return h('span', { class: 'switch-wrap' }, state, btn);
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv() {
  const s = store.get();
  const header = ['csv.week', 'csv.workout', 'csv.exercise', 'csv.set', 'csv.weight', 'csv.reps', 'csv.loggedAt', 'csv.note'].map((k) => t(k));
  const rows = [...s.sets]
    .sort((a, b) => a.week_no - b.week_no || String(a.workout_code).localeCompare(String(b.workout_code)) || String(a.slot_code).localeCompare(String(b.slot_code)) || a.set_no - b.set_no)
    .map((r) => [
      r.week_no,
      r.workout_code,
      store.exerciseName(r.slot_code),
      r.set_no,
      r.weight_kg === null || r.weight_kg === undefined ? '' : fmtNum(Number(r.weight_kg)),
      r.reps,
      r.logged_at ? new Date(r.logged_at).toLocaleString('tr-TR') : '',
      r.note || '',
    ]);
  return { text: `\uFEFF${[header, ...rows].map((line) => line.map(csvCell).join(';')).join('\r\n')}\r\n`, count: rows.length };
}

function exportCsv() {
  const { text, count } = buildCsv();
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `vuranfitness-setler-${todayISO()}.csv`, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast(t('settings.csvDone', { n: count }), { kind: 'success' });
}

function goals(ctx) {
  const s = store.get();
  const g = s.settings?.goals || { bodyWeightKg: null, oneRM: {} };
  const save = (patch) => {
    const cur = store.get().settings;
    const goalsNext = { ...cur.goals, ...patch, oneRM: { ...(cur.goals?.oneRM || {}), ...(patch.oneRM || {}) } };
    actions.saveSettings({ ...cur, goals: goalsNext });
    toast(t('settings.goalsSaved'), { kind: 'success', id: 'goal-saved' });
  };
  const g1 = s.program.config.slots.filter((x) => x.group === 'G1');
  return h(
    'div',
    { class: 'goal-grid' },
    numberField({ label: t('settings.goalBody'), value: g.bodyWeightKg ?? null, suffix: 'kg', fk: 'goal-bw', onCommit: (v) => save({ bodyWeightKg: v }) }),
    g1.map((sl) =>
      numberField({
        label: t('settings.goal1RM', { name: sl.exercise }),
        value: g.oneRM?.[sl.code] ?? null,
        suffix: 'kg',
        fk: `goal-${sl.code}`,
        onCommit: (v) => save({ oneRM: { [sl.code]: v } }),
      }),
    ),
  );
}

export function render(ctx) {
  const s = store.get();
  const rs = { G1: 120, G2: 90, G3: 60, G4: 60, warmup: 30, ...(s.program?.config?.restSeconds || {}) };
  const sync = currentSync();
  const restSummary = ['G1', 'G2', 'G3', 'G4'].map((g) => `${g} ${rs[g]} ${t('app.sn')}`).join(' · ') + ` · ${t('program.restWarmup')} ${rs.warmup} ${t('app.sn')}`;
  const email = s.session?.user?.email || '';

  return h(
    'div',
    { class: 'settings' },
    section(
      { title: t('settings.workout') },
      h('div', { class: 'card list-card' },
        row(t('settings.sound'), soundSwitch(), t('settings.soundHint')),
        row(t('settings.rest'), h('button', {
          type: 'button',
          class: 'btn btn--secondary btn--sm',
          'data-action': 'rest-link',
          onclick: () => {
            try {
              sessionStorage.setItem('vf.program.scroll', 'rest-seconds');
            } catch {
              /* private mode */
            }
            ctx.navigate('/program');
          },
        }, t('settings.restLink')), restSummary)),
    ),
    section({ title: t('settings.goals') }, h('div', { class: 'card' }, goals(ctx))),
    section(
      { title: t('settings.data') },
      h('div', { class: 'card list-card' },
        row(t('settings.csv'), h('button', { type: 'button', class: 'btn btn--secondary btn--sm', 'data-action': 'csv', 'aria-label': t('settings.csv'), onclick: exportCsv },
          h('span', { class: 'btn__icon', html: iconSvg('download', 18) }), t('settings.csvButton')), t('settings.csvHint'))),
    ),
    section(
      { title: t('settings.sync') },
      h('div', { class: 'card list-card' },
        row(t('settings.syncStatus'), h('span', { class: 'set-row__value', 'data-sync-text': '' }, '')),
        row(t('settings.pending'), h('span', { class: 'set-row__value num-text', 'data-sync-count': '' }, String(sync.pending))),
        h('div', { class: 'set-row' },
          h('button', {
            type: 'button',
            class: 'btn btn--secondary btn--block',
            'data-action': 'flush',
            onclick: async (e) => {
              const btn = e.currentTarget;
              btn.disabled = true;
              try {
                const res = await ctx.flush();
                if (res.pending) toast(t('sync.stillPending', { n: res.pending }));
                else toast(t('sync.flushed'), { kind: 'success' });
                for (const err of res.errors || []) toastError(err);
              } catch (err) {
                toastError(err);
              } finally {
                btn.disabled = false;
              }
            },
          }, h('span', { class: 'btn__icon', html: iconSvg('sync', 18) }), t('sync.flush')))),
    ),
    section(
      { title: t('settings.account') },
      h('div', { class: 'card list-card' },
        email ? row(t('settings.signedInAs'), h('span', { class: 'set-row__value' }, email)) : null,
        row(t('settings.version'), h('span', { class: 'set-row__value num-text', 'data-version': '' }, ctx.version)),
        h('div', { class: 'set-row' },
          h('button', {
            type: 'button',
            class: 'btn btn--danger btn--block',
            'data-action': 'sign-out',
            onclick: async () => {
              const ok = await confirmDialog({ title: t('settings.signOutTitle'), body: t('settings.signOutBody'), confirmText: t('settings.signOut'), danger: true });
              if (ok) ctx.signOut();
            },
          }, h('span', { class: 'btn__icon', html: iconSvg('logout', 18) }), t('settings.signOut')))),
    ),
  );
}

export function mounted() {
  // Paint the live sync rows right away.
  updateSync(currentSync());
}
