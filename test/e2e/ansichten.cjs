// Öffnet nacheinander alle Ansichten, Reiter und Dialoge der App und ruft für jede besuch(name, wurzel) auf.
// Gemeinsame Grundlage für bedienhilfen.cjs und sicherheit.cjs.
const SPIELE = ['x01', 'c121', 'cotrain', 'atc', 'cricket', 'bobs27', 'shanghai', 'halveit', 'highscore'];

module.exports = async function ansichten(p, base, besuch, { namen = ['Moritz', 'Anna'], kamera = true, start = true, nurDialoge = false } = {}) {
  const zu = () => p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  const ruhe = () => p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
  const da = async (name, wurzel) => { await ruhe(); await besuch(name, wurzel); };
  if (start) { await p.goto(`${base}/?a=0`); await p.waitForFunction(() => window.dartcam?.master); await da('Startbildschirm', '#view-home'); }
  await p.goto(`${base}/?a=1#master`); await p.waitForFunction(() => window.dartcam?.master?.inited);
  if (!nurDialoge) {
    for (const mode of SPIELE) {
      await p.evaluate(([gameMode, names]) => {
        const m = window.dartcam.master;
        m.startMatch({ mode: gameMode, startScore: 501, legsToWin: 2 }, names.map((name) => ({ name })), 'order');
        for (let i = 0; i < 4; i++) m.addDart({ number: 20, multiplier: 3, score: 60, name: 'T20' }, { source: 'manual', point: { x: i * 3, y: -103 } });
      }, [mode, namen]);
      await da(`Spiel ${mode}`, '#view-master');
    }
    await p.evaluate((names) => window.dartcam.master.startMatch({ mode: 'x01', startScore: 501 }, names.map((name) => ({ name })), 'bull'), namen);
    await da('Ausbullen', '#view-master');
  }
  // ein abgeschlossenes Spiel mit Profil: Statistik, Verlauf, Diagramm, Heatmap
  await p.evaluate((name) => {
    const m = window.dartcam.master, id = (m.playerStore.list().find((x) => x.name === name) || m.playerStore.create(name)).id;
    for (let r = 0; r < 2; r++) {
      m.startMatch({ mode: 'x01', startScore: 101, legsToWin: 1 }, [{ name, profileId: id }], 'order');
      const T = (n, k) => m.addDart({ number: n, multiplier: k, score: n * k, name: `${k === 3 ? 'T' : 'D'}${n}` }, { source: 'manual', point: { x: 2, y: -103 } });
      T(20, 3); T(3, 3); T(16, 2);
    }
  }, namen[0]);
  await da('Spielende', '#view-master');
  if (kamera) {
    for (const tab of ['cams', 'online', 'api', 'measure']) {
      await p.evaluate((t) => { document.querySelector(`.tab[data-tab=${t}]`).click(); document.querySelectorAll('.side-panel details').forEach((d) => { d.open = true; }); }, tab);
      await da(`Reiter ${tab}`, '#view-master');
    }
  }
  await p.click('#btn-new-game');
  for (const mode of SPIELE) {
    await p.evaluate((v) => { const s = document.querySelector('#form-newgame [name=mode]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, mode);
    await da(`Dialog Neues Spiel ${mode}`, '#dlg-newgame');
  }
  await zu();
  await p.click('#btn-players'); await p.click('#pl-table [data-pl=show]'); await da('Dialog Spieler', '#dlg-players');
  await p.click('#pl-detail [data-pl=heat]'); await p.evaluate(() => document.querySelector('#dlg-players').close()); await da('Dialog Heatmap', '#dlg-heat'); await zu();
  await p.click('#btn-settings'); await p.evaluate(() => document.querySelectorAll('#dlg-settings details').forEach((d) => { d.open = true; })); await da('Dialog Einstellungen', '#dlg-settings'); await zu();
  await p.evaluate(() => document.querySelector('#btn-keypad').click()); await da('Dialog Eingabe', '#dlg-keypad'); await zu();
  await p.evaluate(() => document.querySelector('#btn-avg-calc').click());
  await da('Dialog Rechner', '#dlg-calc'); await zu();
  if (kamera) { await p.goto(`${base}/?a=2#camera`); await p.waitForSelector('#view-camera.active'); await da('Zusatzkamera', '#view-camera'); }
  await p.goto(`${base}/?watch=ABC123#watch`); await p.waitForTimeout(300); await da('Zuschauer', '#view-watch');
};
module.exports.SPIELE = SPIELE;
