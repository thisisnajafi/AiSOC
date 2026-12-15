/**
 * The two MITRE panels say which MITRE thing they measure.
 *
 * Reported as "MITRE panels contradict each other": the dashboard showed
 * **No technique coverage yet** beside an efficiency row reading **MITRE
 * coverage 3/201**. They were never measuring the same thing —
 *
 *   * *Top MITRE ATT&CK Tactics* ranks **tactics**, from `Alert.mitre_tactics`
 *     (`metrics.py::get_dashboard_metrics`);
 *   * *MITRE coverage* counts distinct **techniques**, and unions alerts with
 *     every enabled detection rule (`metrics.py::_mitre_covered`).
 *
 * — so two different numbers are legitimate. The copy was not: one panel
 * named the other's unit, and the other claimed its figure came from the
 * tenant's alerts when most of it comes from the rule catalogue. A reader had
 * no way to tell a real disagreement from a wording bug.
 *
 * The empty description was separately false. It promised tactics would rank
 * "once detections start firing", and they will not: the detection engine
 * sets `mitre_techniques` and never `mitre_tactics`
 * (`services/fusion/app/services/detection_engine.py`), so a tenant whose
 * detections fire all day still sees this panel empty.
 *
 * These are wording assertions, which is what the defect is. Populating
 * tactics from techniques is a data change and is deliberately not attempted
 * here — see the pull request.
 *
 * The copy itself has since moved into the i18n catalogue
 * (`src/lib/i18n/messages/en.ts`, Persian in `fa.ts`): `DashboardView.tsx`
 * and `EfficiencyReport.tsx` no longer carry the sentences as JSX literals,
 * they wire a translation key. So each test below checks two things rather
 * than one string search: that the component still wires the key this
 * defect is about (a rename or a revert to a hardcoded string would fail
 * this half), and that the English catalogue entry behind that key still
 * says what the defect was filed about (a bad retranslation would fail this
 * half without touching the JSX at all).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '@/lib/i18n/messages/en';

const dashboard = readFileSync(
  join(__dirname, 'DashboardView.tsx'),
  'utf8',
);
const efficiency = readFileSync(join(__dirname, 'EfficiencyReport.tsx'), 'utf8');

describe('the tactics panel describes tactics', () => {
  it('wires its empty state to the tactic-coverage catalogue keys', () => {
    // The panel's own section, anchored on the heading key, so a rename of
    // either the panel or the keys it wires shows up here rather than
    // silently validating the wrong panel's copy.
    const anchor = dashboard.indexOf("t('dashboard.topMitre')");
    expect(anchor, 'the tactics panel has been renamed').toBeGreaterThan(-1);
    const end = dashboard.indexOf('dashboard.connectedSources', anchor);
    const panel = dashboard.slice(anchor, end > anchor ? end : anchor + 1200);

    expect(panel).toContain("emptyTitle={t('dashboard.noTacticTitle')}");
    expect(panel).toContain("emptyDescription={t('dashboard.noTacticHint')}");
  });

  it('does not call its own empty state "technique coverage"', () => {
    expect(en.dashboard.noTacticTitle).not.toMatch(/technique coverage/i);
  });

  it('names tactics in its empty title', () => {
    expect(en.dashboard.noTacticTitle).toMatch(/tactic/i);
  });

  it('does not promise tactics appear once detections fire', () => {
    // They do not: the detection engine populates `mitre_techniques` only.
    expect(en.dashboard.noTacticHint).not.toMatch(/once detections start firing/i);
  });
});

describe('the coverage row describes techniques', () => {
  // The `<BarRow>`, not the `<LoadingBar>` placeholder above it — only the
  // former carries a description.
  const ROW_LABEL = "label={t('dashboard.attackTechniques')}";

  it('wires the row to the ATT&CK-techniques catalogue key', () => {
    expect(efficiency, 'the coverage row has been renamed').toContain(ROW_LABEL);
    expect(efficiency).toContain("description={t('dashboard.attackTechniquesHint')}");
  });

  /**
   * The row used to be labelled "MITRE coverage", which is the name five
   * different figures carried on one deployment at one moment — 392/392 on
   * the Coverage Advisor, 1/201 here, 22.22% on the SLA page — each
   * measuring something different and none saying which. The label now
   * states the denominator, so the two that remain on the console cannot be
   * read as the same measurement.
   */
  it('does not claim to count tactics', () => {
    expect(en.dashboard.attackTechniques).not.toMatch(/Tactic \+ technique/i);
    expect(en.dashboard.attackTechniques).toMatch(/technique/i);
  });

  it('is not labelled with a name another surface uses for a different figure', () => {
    // "MITRE coverage" over the ATT&CK Enterprise total and "techniques with
    // an enabled rule" over the tenant's own corpus are both legitimate and
    // are not the same number. Sharing a name is what made any two of them
    // contradict each other.
    expect(en.dashboard.attackTechniques).not.toBe('MITRE coverage');
    expect(efficiency).not.toMatch(/label="MITRE coverage"/);
  });

  it('names the denominator it divides by', () => {
    expect(en.dashboard.attackTechniquesHint).toMatch(/ATT&CK Enterprise total/i);
  });
});
