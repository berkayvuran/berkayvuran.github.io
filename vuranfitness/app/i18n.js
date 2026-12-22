// Turkish UI strings (single object) and the number/date formatting the whole UI uses.
// t('key', { var }) replaces {var} placeholders. A missing key returns the key itself so it is visible.

export const STRINGS = {
  // App
  'app.name': 'Vuran Fitness',
  'app.loading': 'Yükleniyor',
  'app.version': 'Sürüm {v}',
  'app.reload': 'Yenile',
  'app.retry': 'Tekrar dene',
  'app.close': 'Kapat',
  'app.cancel': 'Vazgeç',
  'app.save': 'Kaydet',
  'app.edit': 'Düzenle',
  'app.undo': 'Geri al',
  'app.home': 'Ana sayfa',
  'app.sn': 'sn',

  // Navigation
  'nav.home': 'Bugün',
  'nav.workout': 'Antrenman',
  'nav.program': 'Program',
  'nav.week': 'Hafta',
  'nav.progress': 'Gelişim',
  'nav.settings': 'Ayarlar',
  'nav.main': 'Ana menü',

  // Sync chip
  'sync.online': 'Eşitlendi',
  'sync.offline': 'Çevrimdışı',
  'sync.syncing': 'Eşitleniyor',
  'sync.pending': '{n} bekleyen kayıt',
  'sync.offlinePending': 'Çevrimdışı · {n} bekleyen',
  'sync.flush': 'Şimdi eşitle',
  'sync.flushed': 'Kayıtlar eşitlendi',
  'sync.stillPending': '{n} kayıt hâlâ bekliyor',
  'sync.fromCache': 'Çevrimdışı: son kaydedilen veriler gösteriliyor',

  // Boot / errors
  'boot.noProgramTitle': 'Program bulunamadı',
  'boot.noProgramBody': 'Supabase\'de program kaydı yok. Program kurulum dosyası henüz çalıştırılmamış görünüyor. Kurulumdan sonra bu sayfayı yenile.',
  'boot.errorTitle': 'Veriler yüklenemedi',
  'boot.errorBody': 'Bağlantıyı kontrol edip tekrar dene.',
  'boot.signOut': 'Çıkış yap',

  // Login
  'login.title': 'Giriş yap',
  'login.subtitle': 'Antrenman takibine devam etmek için giriş yap.',
  'login.email': 'E-posta',
  'login.password': 'Şifre',
  'login.submit': 'Giriş yap',
  'login.busy': 'Giriş yapılıyor',
  'login.missing': 'E-posta ve şifreyi gir.',

  // Groups
  'group.G1': 'Ana kaldırışlar',
  'group.G2': 'İkincil',
  'group.G3': 'Yardımcı',
  'group.G4': 'Tamamlayıcı',

  // Setup
  'setup.title': 'Kurulum',
  'setup.intro': 'Her hareket için bir test seti gir: kaldırdığın kilo ve tekrar. Başlangıç kilosu buradan hesaplanır. Dumbbell hareketlerinde iki dumbbell\'ın toplam kilosunu yaz. Boş bıraktığın hareketin kilosu ilk setinde sorulur.',
  'setup.exercise': 'Hareket',
  'setup.other': 'Başka…',
  'setup.customName': 'Hareket adı',
  'setup.testWeight': 'Test kilosu',
  'setup.testReps': 'Tekrar',
  'setup.oneRM': '1RM ≈ {v}',
  'setup.oneRMEmpty': '1RM için test setini gir',
  'setup.start': 'Başlangıç',
  'setup.manual': 'Elle girildi',
  'setup.bodyweight': 'Vücut ağırlığı',
  'setup.bodyweightShort': 'VA',
  'setup.submit': 'Programı başlat',
  'setup.filled': '{n} / {total} hareketin başlangıç kilosu hazır',
  'setup.later': 'Kurulumu sonra bitir',

  // Home
  'home.title': 'Bugün',
  'home.week': 'Hafta {n} / {total}',
  'home.restWeek': 'Dinlenme haftası',
  'home.restWeekSub': 'Kilolar son haftanın %70\'i. Hafif çalış, toparlan.',
  'home.progress': 'Bu haftanın antrenmanları',
  'home.stateDone': 'tamamlandı',
  'home.stateSkipped': 'atlandı',
  'home.stateOpen': 'bekliyor',
  'home.stateActive': 'sürüyor',
  'home.pillLabel': 'Antrenman {code}: {state}',
  'home.bodyWeight': 'Vücut ağırlığı',
  'home.bodyWeightValue': 'Bu hafta: {v}',
  'home.bodyWeightEmpty': 'Bu hafta henüz girilmedi',
  'home.bodyWeightAdd': 'Gir',
  'home.bodyWeightInput': 'Bu haftanın vücut ağırlığı (kg)',
  'home.bodyWeightSaved': 'Vücut ağırlığı kaydedildi',
  'home.workoutTitle': 'Antrenman {code}',
  'home.restWorkoutTitle': 'Dinlenme {n}',
  'home.suggested': 'Sıradaki',
  'home.later': 'Sonra',
  'home.inProgress': 'Devam eden',
  'home.start': 'Antrenmana başla',
  'home.continue': 'Antrenmana devam et',
  'home.pick': 'Başka seç',
  'home.skip': 'Atla',
  'home.pickTitle': 'Antrenman seç',
  'home.pickHint': 'Bu hafta bekleyen antrenmanlar. Birine dokun, başlasın.',
  'home.pickStart': 'Başla',
  'home.pickSkip': 'Atla',
  'home.pickStartLabel': 'Antrenman {code} başla',
  'home.pickSkipLabel': 'Antrenman {code} atla',
  'home.skipTitle': '{name} atlansın mı?',
  'home.skipBody': 'Atlanan antrenmanın kiloları bir sonraki haftaya aynen taşınır. Hafta ilerlemeye devam eder.',
  'home.skipBodyLogged': 'Kaydettiğin setler kalır. Başladığın hareketlerde eksik setler 0 tekrar sayılır: son sete göre ilerleyen bir hareketin (ana kaldırışlar gibi) son seti eksikse kilosu gelecek hafta %10 düşer. Hiç set girmediğin hareketlerin kiloları aynen taşınır.',
  'home.skipConfirm': 'Atla',
  'home.skipped': '{name} atlandı',
  'home.weightMissing': 'kilo girilecek',
  'home.openSetup': 'Kilolar eksik: Kurulum ekranını aç',
  'home.exercises': '{n} hareket',
  'home.cycleDoneTitle': 'Döngü tamamlandı',
  'home.cycleDoneBody': 'On iki hafta ve dinlenme haftası bitti. Yeni döngü bitirdiğin kilolarla devam etmez: son haftan yeni test setin olur ya da 10. haftanın kilolarına dönersin.',
  'home.newCycle': 'Yeni döngü başlat',
  'home.newCycleTitle': 'Yeni döngü nasıl başlasın?',
  'home.newCycleBody': 'Bu döngü arşivlenir ve 1. haftadan yeni bir döngü başlar. Başlangıç kilolarını nasıl belirleyeceğini seç, sonra Program sayfasında istediğini değiştirebilirsin.',
  'home.newCycleConfirm': 'Başlat',
  'home.newCycleDone': 'Döngü {n} başladı',
  'home.newCycleOptions': 'Başlangıç kiloları',
  'home.newCycleRecommended': 'Önerilen',
  'home.newCycleFreshTitle': 'Temiz başlangıç',
  'home.newCycleFreshBody': '12. haftadaki kilon ve en iyi tekrarın yeni test seti olur; başlangıç kiloları formülle yeniden hesaplanır.',
  'home.newCycleWeek10Title': '10. hafta kilolarıyla devam',
  'home.newCycleWeek10Body': 'Başlangıç kiloları 10. haftanın çalışma kiloları olur, test setleri boşaltılır.',
  'home.cycle': 'Döngü {n}',
  'home.weekTable': 'Hafta {n} tablosu',
  'home.restWeekTable': 'Dinlenme haftası tablosu',

  // Active workout banner
  'banner.active': '{name} sürüyor · {done}/{total}',
  'banner.open': 'Antrenmana dön',

  // Workout
  'workout.weekSub': 'Hafta {n}',
  'workout.restWeekSub': 'Dinlenme haftası',
  'workout.position': '{i} / {n}',
  'workout.prev': 'Önceki',
  'workout.next': 'Sonraki',
  'workout.prevLabel': 'Önceki hareket',
  'workout.nextLabel': 'Sonraki hareket',
  'workout.overview': 'Hareketler',
  'workout.overviewLabel': 'Hareket listesini aç',
  'workout.finish': 'Bitir',
  'workout.finishTitle': 'Antrenman bitsin mi?',
  'workout.finishMissing': '{n} set kaydedilmedi. Eksik setler 0 tekrar sayılır.',
  'workout.finishDrop': 'Son seti eksik olduğu için gelecek hafta kilosu %10 düşecek: {names}.',
  'workout.finishNotes': 'Hiç set girmediğin hareketin notu kaydedilmez: {names}.',
  'workout.finishCarry': 'Hiç set girmediğin hareketlerin kiloları aynen taşınır.',
  'workout.finishAll': 'Tüm setler kaydedildi.',
  'workout.finishConfirm': 'Bitir',
  'workout.finishDisabled': 'Bitirmek için en az bir set kaydet',
  'workout.lastWeek': 'Geçen hafta',
  'workout.firstWeek': 'İlk hafta',
  'workout.warmups': 'Isınma',
  'workout.warmupLabel': 'Isınma seti {v}, dinlenmeyi başlat',
  'workout.warmupLabelReps': 'Isınma seti {v}, {r} tekrar, dinlenmeyi başlat',
  'workout.restHint': 'Her ✓ sonrası {t} dinlenme sayacı başlar',
  'workout.restHintWarm': 'Her ✓ sonrası {t} dinlenme sayacı başlar, ısınma çipinde {w}',
  'workout.dumbbellHint': 'İki dumbbell\'ın toplamı',
  'workout.dumbbellHands': 'İki dumbbell\'ın toplamı · her el {kg}',
  'workout.discard': 'Antrenmanı sıfırla',
  'workout.discardTitle': 'Antrenman sıfırlansın mı?',
  'workout.discardBody': 'Bu antrenmanda kaydedilen {n} set ve notlar silinir, antrenman yeniden açılır. Kilolar ve program değişmez.',
  'workout.discardConfirm': 'Sıfırla',
  'workout.discarded': '{name} sıfırlandı',
  'workout.weight': 'Çalışma kilosu',
  'workout.weightHint': 'Yazmak için sayıya dokun',
  'workout.bodyweight': 'Vücut ağırlığı ile',
  'workout.set': 'Set {n}',
  'workout.target': '{v}',
  'workout.targetLabel': 'Hedef {v}',
  'workout.repsShort': '{r} tekrar',
  'workout.edit': 'Set {n} düzelt: {v}',
  'workout.finishAction': 'Antrenmanı bitir',
  'workout.nextSet': 'Set {n} · {kg} × {r}',
  'workout.nextSetBw': 'Set {n} · {r} tekrar',
  'workout.nextWarm': 'Isınma · {kg} × {r}',
  'workout.nextWarmNoReps': 'Isınma · {kg}',
  'workout.repsLabel': 'Set {n} tekrar',
  'workout.log': 'Set {n} kaydet',
  'workout.update': 'Set {n} güncelle',
  'workout.loggedLabel': 'Set {n} kaydedildi',
  'workout.setSaved': 'Set {n} kaydedildi',
  'workout.setUndone': 'Set {n} geri alındı',
  'workout.setRemoved': 'Set {n} silindi',
  'workout.removeSet': 'Bu seti sil',
  'workout.nextTag': 'Sıradaki',
  'workout.notes': 'Not',
  'workout.notesPlaceholder': 'Bu hareketle ilgili not',
  'workout.gifLabel': '{name} animasyonunu büyüt',
  'workout.rpe': 'RPE {v}',
  'workout.skipped': 'Bu antrenman atlandı',
  'workout.skippedBody': 'Atlanan antrenmana yine de başlayabilirsin.',
  'workout.unskip': 'Yine de başla',
  'workout.notOpen': 'Bu antrenman bu hafta açık değil',
  'workout.exit': 'Ana sayfaya dön',
  'workout.done': '{n} / {total} set',

  // Focus player (one step of the exercise at a time)
  'player.warmup': 'Isınma {k} / {n}',
  'player.set': 'Set {n} / {total}',
  'player.target': 'hedef {v}',
  'player.done': 'Bitti',
  'player.exerciseDone': '{name} bitti',
  'player.nextExercise': 'Sıradaki hareket: {name}',
  'player.viewList': 'Tüm setler',
  'player.viewListLabel': 'Tüm setleri liste olarak göster',
  'player.viewFocus': 'Odak',
  'player.viewFocusLabel': 'Odak görünümü: her seferinde tek adım',
  'player.restNext': 'Sıradaki',
  'player.railSets': 'Set',
  'player.railWarm': 'Isınma: {n} / {total} bitti',
  'player.railSetsLabel': 'Setler: {n} / {total} kaydedildi',
  'player.railSetsOpen': 'Setler: {n} / {total} kaydedildi. Düzeltmek için tüm setleri aç',
  'player.workingWeight': 'Çalışma kilosu {kg}',
  'player.changeWeight': 'Değiştir',
  'player.weightTitle': 'Çalışma kilon kaç?',
  'player.weightSub': 'Isınmaların ve gelecek haftan buna göre hesaplanır.',
  'player.weightOk': 'Devam',
  'player.restAfter': 'Bitince {t} dinlenme',
  'player.repsUnit': 'tekrar',
  'player.amrap': 'Son set: formun bozulmadan yapabildiğin kadar',
  'player.nextWarm': 'Isınma {k} · {kg} × {r}',
  'player.nextWarmNoReps': 'Isınma {k} · {kg}',

  // Stepper
  'stepper.empty': 'girilmedi',
  'stepper.less': '{label} azalt',
  'stepper.more': '{label} artır',

  // Rest timer
  'timer.label': 'Dinlenme',
  'timer.add': '+30 sn',
  'timer.addLabel': 'Dinlenmeye 30 saniye ekle',
  'timer.skip': 'Geç',
  'timer.next': 'Sıradaki',
  'timer.compactLabelName': 'Dinlenme sürüyor, {t} kaldı. {name} hareketine dön',
  'timer.skipLabel': 'Dinlenmeyi bitir',
  'timer.remaining': 'Dinlenme: {t}',
  'timer.compactLabel': 'Dinlenme sürüyor, {t} kaldı',
  'timer.done': 'Dinlenme bitti',
  'timer.startAnnounce': 'Dinlenme {d}',
  'timer.secondsLeft': '{n} saniye',
  'timer.min': '{n} dakika',
  'timer.sec': '{n} saniye',

  // RPE
  'rpe.low': 'hafif, 4+ tekrar payı bırak',
  'rpe.7': '3 tekrar payı bırak',
  'rpe.8': '2 tekrar payı bırak',
  'rpe.9': '1 tekrar payı bırak',
  'rpe.10': 'Maksimum',

  // Summary
  'summary.title': '{name} bitti',
  'summary.sub': 'Hafta {n} · {date}',
  'summary.saved': 'Her şey kaydedildi. Gelecek haftanın kiloları hazır.',
  'summary.savedMissing': 'Kaydedildi. {n} set eksikti: eksik setler 0 tekrar sayıldı, gelecek haftanın kiloları buna göre hesaplandı.',
  'summary.savedRest': 'Her şey kaydedildi. İyi dinlen.',
  'summary.noSets': 'Set kaydedilmedi',
  'summary.next': 'Gelecek hafta',
  'summary.oneRM': 'Tahmini 1RM',
  'summary.home': 'Bugün\'e dön',
  'summary.week': 'Haftayı gör',

  // Program
  'program.title': 'Program',
  'program.cycle': 'Döngü {n} · Hafta {w}',
  'program.cycleRest': 'Döngü {n} · Dinlenme haftası',
  'program.intro': 'Başlangıç tablosu. Değişiklikler hemen kaydedilir.',
  'program.colGroup': 'Grup',
  'program.colExercise': 'Hareket',
  'program.colTestWeight': 'Test kilosu',
  'program.colTestReps': 'Tekrar',
  'program.col1RM': 'Test 1RM',
  'program.colStart': 'Başlangıç',
  'program.colNext': 'Sonraki antrenman',
  'program.colNextShort': 'Sonraki',
  'program.withKg': '{label} (kg)',
  'program.blockTitle': 'Antrenman {code} · sonraki: Hafta {n}',
  'program.openWeek': 'Hafta {n} tablosunu aç ›',
  'program.openRestWeek': 'Dinlenme haftası tablosunu aç ›',
  'program.manualHint': 'Başlangıç kilosunu elle girdin: test seti değişse de bu kilo kalır.',
  'program.colInc': 'Artış',
  'program.colScheme': 'Şema',
  'program.colRpe': 'RPE',
  'program.nextWeek': 'Hafta {n}',
  'program.override': 'Elle değiştirildi',
  'program.overrideSaved': '{name}: hafta {n} için {v}',
  'program.overrideRemoved': '{name}: hesaplanan kiloya dönüldü',
  'program.undoLabel': '{name} için elle girilen kiloyu geri al',
  'program.restTitle': 'Setler arası dinlenme',
  'program.restIntro': 'Grup başına saniye. Isınma setlerinden sonra ayrı süre.',
  'program.restWarmup': 'Isınma',
  'program.restSaved': 'Dinlenme süreleri kaydedildi',
  'program.danger': 'Döngü',
  'program.restart': 'Döngüyü yeniden başlat',
  'program.restartBody': 'Bu döngü arşivlenir ve 1. haftadan yeni bir döngü başlar. Başlangıç kiloları aynen korunur.',
  'program.restartTitle': 'Döngü yeniden başlasın mı?',
  'program.restartConfirm': 'Yeniden başlat',
  'program.weeks': 'Haftalar',
  'program.saved': 'Kaydedildi',
  'program.bodyweight': 'Vücut ağırlığı',
  'program.slotLabel': '{code} hareketi',
  'program.testWeightLabel': '{name} test kilosu',
  'program.testRepsLabel': '{name} test tekrarı',
  'program.startLabel': '{name} başlangıç kilosu',
  'program.nextLabel': '{name} sonraki antrenman kilosu',

  // Week
  'week.title': 'Hafta {n}',
  'week.restTitle': 'Dinlenme haftası',
  'week.switch': 'Hafta seç',
  'week.restShort': 'Din.',
  'week.weekChip': 'Hafta {n}',
  'week.colExercise': 'Hareket',
  'week.colKg': 'Kg',
  'week.colScheme': 'Şema',
  'week.colRpe': 'RPE',
  'week.colWarmups': 'Isınma',
  'week.colSet': 'Set {n}',
  'week.colNote': 'Not',
  'week.editHint': 'Hücreye tıklayıp yaz. Enter sonraki hücreye geçer, Esc vazgeçer.',
  'week.readOnly': 'Telefonda yalnızca okunur. Düzeltmek için bilgisayardan aç.',
  'week.plannedLegend': 'Gri italik: planlanan.',
  'week.notePlaceholder': 'Not ekle',
  'week.notNumber': 'Sayı gir, örneğin 52,5. Esc eski değere döner.',
  'week.notWhole': 'Tekrar için bir sayı gir. Esc eski değere döner.',
  'week.block': 'Antrenman {code}',
  'week.restBlock': 'Dinlenme {n}',
  'week.cellLabel': '{name}, set {n} tekrar',
  'week.kgLabel': '{name}, kilo',
  'week.noteLabel': '{name}, not',
  'week.saved': 'Kaydedildi',
  'week.needKg': 'Önce bu satırın kilosunu gir',
  'week.needSet': 'Not için önce bir set gir',
  'week.statusDone': 'Bitti · {date}',
  'week.statusSkipped': 'Atlandı · {date}',
  'week.statusStarted': 'Başladı · {date}',
  'week.statusOpen': 'Bekliyor',
  'week.plannedHint': 'Planlanan kilo',
  'week.openWorkout': 'Antrenmanı aç',
  'week.startWorkout': 'Başla',
  'week.continueWorkout': 'Devam et',

  // Progress
  'progress.title': 'Gelişim',
  'progress.mainChart': 'Ana kaldırışlar',
  'progress.mainChartSub': 'Tahmini 1RM (düz çizgi) ve çalışma kilosu (kesikli), haftalara göre',
  'progress.weightSeries': '{name} çalışma kilosu',
  'progress.emptyTitle': 'Henüz kayıt yok',
  'progress.emptyBody': 'İlk antrenmanını kaydettiğinde tahmini 1RM, kilolar ve grafikler burada görünür.',
  'progress.loggedKey': 'Kaydedilen',
  'progress.plannedKey': 'Planlanan',
  'progress.bodyChart': 'Vücut ağırlığı',
  'progress.bodyChartSub': 'Haftalık ölçüm',
  'progress.oneRMSeries': '{name} 1RM',
  'progress.goalNamed': 'Hedef {name}',
  'progress.goal': 'Hedef',
  'progress.goalDelta': 'Hedefe {v}',
  'progress.goalReached': 'Hedef aşıldı · +{v}',
  'progress.goalHit': 'Hedefte',
  'progress.noGoal': 'Hedef yok',
  'progress.current': 'Son tahmini 1RM',
  'progress.noData': 'Henüz kayıt yok',
  'progress.allTitle': 'Tüm hareketler',
  'progress.allSub': 'Çalışma kilosu, haftalara göre',
  'progress.allSelect': 'Hareket seç',
  'progress.cycleTitle': 'Döngü tablosu',
  'progress.cycleSub': 'Bir haftayı seçip tablosunu aç',
  'progress.colWeek': 'Hafta',
  'progress.restWeek': 'Dinlenme',
  'progress.cellDone': 'Bitti, {date}',
  'progress.cellSkipped': 'Atlandı, {date}',
  'progress.cellOpen': 'Bekliyor',

  // Settings
  'settings.title': 'Ayarlar',
  'settings.workout': 'Antrenman',
  'settings.sound': 'Sesli uyarı',
  'settings.soundHint': 'Dinlenmenin son 3 saniyesinde ve sonunda bip',
  'settings.rest': 'Dinlenme süreleri',
  'settings.restLink': 'Düzenle',
  'settings.goals': 'Hedefler',
  'settings.goalBody': 'Vücut ağırlığı',
  'settings.goal1RM': '{name} 1RM',
  'settings.goalsSaved': 'Hedef kaydedildi',
  'settings.data': 'Veri',
  'settings.csv': 'Bu döngünün setleri (CSV)',
  'settings.csvHint': 'Aktif döngüde kaydedilen tüm setler, Excel ile açılır',
  'settings.csvButton': 'İndir',
  'settings.csvDone': '{n} set dışa aktarıldı',
  'settings.sync': 'Eşitleme',
  'settings.syncStatus': 'Durum',
  'settings.pending': 'Bekleyen kayıt',
  'settings.account': 'Hesap',
  'settings.signOut': 'Çıkış yap',
  'settings.signOutTitle': 'Çıkış yapılsın mı?',
  'settings.signOutBody': 'Bekleyen kayıtlar cihazda kalır, tekrar giriş yapınca gönderilir.',
  'settings.version': 'Sürüm',
  'settings.signedInAs': 'Giriş yapan',
  'settings.on': 'Açık',
  'settings.off': 'Kapalı',

  // CSV header
  'csv.week': 'hafta',
  'csv.workout': 'antrenman',
  'csv.exercise': 'hareket',
  'csv.set': 'set',
  'csv.weight': 'kilo',
  'csv.reps': 'tekrar',
  'csv.loggedAt': 'kayıt zamanı',
  'csv.note': 'not',

  // Generic toasts
  'toast.saved': 'Kaydedildi',
};

/**
 * Translate a key with {var} interpolation.
 * @param {string} key
 * @param {Record<string, unknown>} [vars]
 * @returns {string}
 */
export function t(key, vars) {
  const s = STRINGS[key];
  if (s === undefined) return key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Turkish number: decimal comma, no trailing zeros, at most 2 decimals. null → "-".
 * @param {number|null|undefined} n
 */
export function fmtNum(n) {
  if (!isNum(n)) return '-';
  let s = (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
  if (s === '-0') s = '0';
  return s.replace('.', ',');
}

/** "42,5 kg" ; null → "-". */
export function fmtKg(n) {
  return isNum(n) ? `${fmtNum(n)} kg` : '-';
}

/**
 * Parse a number typed with a comma or a dot. Empty or invalid → null.
 * @param {unknown} v
 * @returns {number|null}
 */
export function parseNum(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  if (!s || !/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Date as "21.12.2026" (tr-TR). Accepts ISO strings, Date or yyyy-mm-dd. */
export function fmtDate(v) {
  if (!v) return '';
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00`) : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('tr-TR');
}

/** Day and short month: "1 Eki" (a bare "1.10" reads like a fraction in a table). */
export function fmtDayMonth(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

/** Seconds → "1:30". */
export function fmtClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** RPE description per SPEC 2.5. */
export function rpeText(rpe) {
  if (rpe === null || rpe === undefined || rpe === '') return '';
  const r = Number(rpe);
  if (!Number.isFinite(r)) return '';
  if (r <= 6) return STRINGS['rpe.low'];
  if (r >= 10) return STRINGS['rpe.10'];
  return STRINGS[`rpe.${Math.round(r)}`] || '';
}

/** Scheme for display: "4x5+" → "4×5+". */
export function fmtScheme(s) {
  return String(s || '').replace(/x/i, '×');
}

/** Reps list "5 / 5 / 5 / 8"; missing sets shown as "-". */
export function fmtReps(reps) {
  if (!Array.isArray(reps) || !reps.length) return '-';
  return reps.map((r) => (r === null || r === undefined ? '-' : String(r))).join(' / ');
}

/** Today as yyyy-mm-dd in local time. */
export function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
