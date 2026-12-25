"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";

/**
 * نظام اللغتين (عربي/إنجليزي) للعبة خدعة.
 * العربية هي الافتراضية؛ اختيار المستخدم يُحفظ في localStorage
 * ويُطبَّق بعد الترطيب (hydration) حتى لا يختلف عرض الخادم عن العميل.
 */

export type Lang = "ar" | "en";
export type DictKey = keyof typeof ar;
export type TranslateVars = Record<string, string | number>;

const STORAGE_KEY = "khed3a-lang";

const ar = {
  // ===== عام =====
  "common.secondsShort": "ث",
  "common.percent": "٪",
  "common.plusPoints": "+{points} نقطة",
  "common.zeroPoints": "+0 نقطة",
  "common.points": "{points} نقطة",
  "common.you": "أنت",
  "common.playerFallback": "لاعب",
  "common.hostLabel": "مضيف الغرفة (Host)",
  "common.roundOf": "جولة {current} من {total}",
  "common.backHome": "الرجوع للصفحة الرئيسية",
  "common.backToHome": "العودة للصفحة الرئيسية",
  "common.backToOnline": "العودة للعب الأونلاين",
  "common.home": "الصفحة الرئيسية",
  "common.retry": "حاول تاني",
  "common.dismiss": "إخفاء",
  "common.checkingAccount": "جاري التحقق من حسابك...",
  "common.worksOffline": "يشتغل من غير نت خالص",
  "common.tagline": "ألغاز سريعة، خدع ذكية، ومنافسة مباشرة مع أصحابك!",
  "common.correct": "إجابة عبقرية!",
  "common.wrong": "وقعت في الخدعة!",
  "common.timeUp": "انتهى الوقت!",
  "common.lifeline": "كارت الخدعة — احذف إجابتين (مرة واحدة)",
  "common.lifelineUsed": "تم استخدام كارت الخدعة",
  "common.timeLeft": "الوقت المتبقي",
  "common.showingFinal": "عرض النتائج النهائية...",
  "common.nextRoundSoon": "الانتقال للجولة التالية...",

  // ===== عناوين الصفحات =====
  "title.home": "خدعة | Khed3a — تحدي الألغاز الجماعي السريع",
  "title.online": "العب أونلاين | خدعة Khed3a",
  "title.solo": "اللعب الفردي أوفلاين | خدعة Khed3a",
  "title.local": "العب على نفس الجهاز أوفلاين | خدعة Khed3a",
  "title.auth": "تسجيل الدخول | خدعة Khed3a",
  "title.offline": "أنت أوفلاين | خدعة Khed3a",
  "title.room": "غرفة لعب | خدعة Khed3a",

  // ===== الشريط العلوي =====
  "nav.modes": "أنماط اللعب",
  "nav.how": "إزاي تلعب؟",
  "nav.categories": "التصنيفات",
  "nav.solo": "اللعب الفردي",
  "nav.local": "نفس الجهاز",
  "nav.sectionsAria": "أقسام اللعبة",
  "nav.homeAria": "خدعة — الصفحة الرئيسية",
  "nav.signIn": "دخول",
  "nav.signOut": "خروج",
  "nav.playOnline": "العب أونلاين",
  "nav.openMenu": "فتح القائمة",
  "nav.closeMenu": "إغلاق القائمة",
  "nav.switchToEnglish": "Switch to English",
  "nav.switchToArabic": "التبديل للعربية",

  // ===== الصفحة الرئيسية =====
  "landing.inviteTitle": "وصلك رابط دعوة لغرفة أونلاين!",
  "landing.inviteCode": "كود الغرفة:",
  "landing.enterRoom": "ادخل الغرفة",
  "landing.badgeFast": "تحدي ألغاز جماعي سريع",
  "landing.badgeOffline": "فيه لعب أوفلاين من غير نت",
  "landing.heroTitle": "مين هيقع في الخدعة؟",
  "landing.heroText":
    "ألغاز سريعة وخدع ذكية، ووقت قصير لكل سؤال تختاره بنفسك (من 10 لـ30 ثانية). العب لوحدك وكسّر أحسن نتيجة ليك، أو سلّم الموبايل لأصحابك على نفس الجهاز، أو اعمل غرفة أونلاين وتحداهم مباشرة.",
  "landing.startPlaying": "ابدأ اللعب",
  "landing.playOnlineFriends": "العب أونلاين مع أصحابك",
  "landing.bestScore": "أحسن نتيجة ليك في اللعب الفردي: {score} نقطة — تقدر تكسرها؟",
  "landing.demoTitle": "جرّب سؤال على السريع",
  "landing.demoTime": "15 ثانية في اللعبة",
  "landing.demoNext": "جرّب سؤال تاني",
  "landing.lifelineTitle": "كارت الخدعة",
  "landing.lifelineText": "مرة واحدة في المباراة، احذف إجابتين غلط وخلي فرصتك النص بالنص.",
  "landing.speedTitle": "السرعة = نقاط",
  "landing.speedText": "الإجابة الصح بتديك من 500 لـ1000 نقطة على قد سرعتك.",
  "landing.modesTitle": "أنماط اللعب",
  "landing.modesSubtitle": "اختار الطريقة اللي تناسب قعدتك — اتنين منهم بيشتغلوا من غير إنترنت خالص.",
  "landing.offlineBadge": "أوفلاين",
  "landing.liveBadge": "مباشر",
  "landing.soloTitle": "اللعب الفردي",
  "landing.soloText":
    "تحدى نفسك في جولات سريعة، اجمع نقاط على قد سرعتك، وكسّر أحسن نتيجة ليك. نتيجتك بتتحفظ على جهازك.",
  "landing.soloCta": "ابدأ التحدي",
  "landing.localTitle": "نفس الجهاز",
  "landing.localText":
    "من 2 لـ6 لاعبين على موبايل واحد: كل واحد يجاوب على نفس السؤال في دوره، وبعدين نكشف مين وقع في الخدعة.",
  "landing.localCta": "العبوا سوا",
  "landing.onlineTitle": "أونلاين",
  "landing.onlineText":
    "اعمل غرفة بحسابك الموحّد وابعت الكود أو رابط الدعوة لأصحابك، والعبوا ضد بعض لحظة بلحظة من أي مكان.",
  "landing.onlineCta": "اعمل غرفة",
  "landing.howTitle": "إزاي تلعب؟",
  "landing.howSubtitle": "القواعد بسيطة، بس الأسئلة هي اللي فيها الخدعة.",
  "landing.step1Title": "اقرأ السؤال بسرعة",
  "landing.step1Text":
    "كل سؤال ليه وقت قصير تختاره قبل اللعب (10 لـ30 ثانية)، والأسئلة مصممة تخدع اللي بيجاوب من غير ما يفكر.",
  "landing.step2Title": "اختار قبل ما الوقت يخلص",
  "landing.step2Text":
    "اختار إجابة واحدة من أربعة. محتار؟ استخدم كارت الخدعة مرة واحدة واحذف إجابتين غلط.",
  "landing.step3Title": "الأسرع يكسب أكتر",
  "landing.step3Text": "الصح السريع ياخد لحد 1000 نقطة، وبعد كل سؤال بنشرح لك الخدعة كانت فين.",
  "landing.categoriesTitle": "تصنيفات الأسئلة",
  "landing.categoriesSubtitle": "{count} سؤال في 4 تصنيفات — دوس على أي تصنيف وابدأ بيه على طول.",
  "landing.categoryQuestions": "{count} سؤال",
  "landing.footerText": "خدعة — ألغاز سريعة وخدع ذكية تلعبها لوحدك أو مع أصحابك، أونلاين أو أوفلاين.",
  "landing.footerByMickey": "ألعاب ومشاريع M1ckey",

  // ===== صفحة الأونلاين =====
  "home.badge": "نسخة جماعية فورية",
  "home.gateTitle": "اللعب الأونلاين محتاج حساب",
  "home.gateText":
    "سجّل دخولك بحسابك الموحّد لألعاب ميكي عشان تعمل غرفة أو تنضم لغرفة أصحابك — نفس الحساب بيشتغل في خدعة وGuess the Number وباقي الألعاب. اللعب الفردي ونفس الجهاز بيشتغلوا من غير حساب.",
  "home.signIn": "تسجيل الدخول",
  "home.signUp": "إنشاء حساب جديد",
  "home.nicknameLabel": "اسمك في اللعبة",
  "home.nicknamePlaceholder": "مثال: أحمد، سارة، المخ المخادع...",
  "home.createRoom": "إنشاء غرفة جديدة",
  "home.creatingRoom": "جاري إنشاء الغرفة...",
  "home.orJoin": "أو انضم لغرفة موجودة",
  "home.join": "انضمام",
  "home.roomCodeAria": "كود الغرفة",
  "home.nameTooShort": "اكتب اسماً من حرفين على الأقل قبل المتابعة.",
  "home.nameTooLong": "الاسم طويل جداً — الحد الأقصى 20 حرفاً.",
  "home.codeLength": "كود الغرفة يجب أن يتكون من {length} حروف أو أرقام.",
  "home.devNote":
    "ملاحظة للمطور: أضف متغيرات NEXT_PUBLIC_SUPABASE_URL وNEXT_PUBLIC_SUPABASE_ANON_KEY داخل ملف .env.local لتفعيل اللعب الجماعي المباشر.",
  "home.featureTime": "10–30 ثانية",
  "home.featureTimeSub": "لكل سؤال",
  "home.featureLifeline": "كارت الخدعة",
  "home.featureLifelineSub": "احذف إجابتين",
  "home.featureSpeed": "السرعة تفوز",
  "home.featureSpeedSub": "نقاط مضاعفة",
  "home.noNet": "مفيش نت؟ أو عايز تلعب من غير غرف؟",
  "home.soloOffline": "اللعب الفردي أوفلاين",
  "home.localOffline": "نفس الجهاز مع أصحابك",

  // ===== اللوبي =====
  "lobby.shareCode": "شارك كود الغرفة مع أصحابك",
  "lobby.copyCode": "نسخ الكود",
  "lobby.copiedCode": "تم نسخ الكود",
  "lobby.copyLink": "نسخ رابط الدعوة",
  "lobby.qrCaption": "صوّر الكود بكاميرا الموبايل عشان تدخل على طول",
  "lobby.qrAlt": "كود QR لدخول الغرفة",
  "lobby.copiedLink": "تم نسخ الرابط",
  "lobby.playersTitle": "اللاعبون في الغرفة",
  "lobby.playersCountOne": "{count} لاعب",
  "lobby.playersCountMany": "{count} لاعبين",
  "lobby.loadingPlayers": "جاري تحميل قائمة اللاعبين...",
  "lobby.connected": "متصل",
  "lobby.connecting": "جاري الاتصال...",
  "lobby.disconnected": "غير متصل",
  "lobby.leaveRoom": "مغادرة الغرفة",
  "lobby.exit": "خروج",
  "lobby.settingsTitle": "إعدادات الجولة",
  "lobby.roundsLabel": "عدد الجولات",
  "lobby.availableNow": "المتوفر حالياً: {count} {unit}",
  "lobby.riddleOne": "لغز",
  "lobby.riddlesMany": "ألغاز",
  "lobby.roundsButton": "{count} جولات",
  "lobby.roundsWarning":
    "يوجد حالياً {available} {unit} في التصنيفات الشغالة، لذا ستُلعَب {effective} {roundsUnit} تلقائياً حتى إضافة المزيد.",
  "lobby.questionOne": "سؤال",
  "lobby.questionsMany": "أسئلة",
  "lobby.roundOne": "جولة",
  "lobby.roundsMany": "جولات",
  "lobby.categoryLabel": "تصنيفات الأسئلة",
  "lobby.categoryHint": "شغّل واقفل التصنيفات اللي عايزها — لازم واحد على الأقل يفضل شغال.",
  "lobby.categoryAll": "الكل",
  "lobby.categoryAllSummary": "الكل (تحدي متنوع)",
  "lobby.questionTime": "وقت السؤال",
  "lobby.startGame": "ابدأ اللعبة",
  "lobby.summaryQuestionTime": "وقت السؤال",
  "lobby.waitingHost": "في انتظار المضيف (Host) لبدء اللعبة...",

  // ===== شاشة اللعب =====
  "game.leave": "مغادرة",
  "game.waitingOthers": "في انتظار باقي اللاعبين...",
  "game.answeredAria": "عدد من أجابوا",
  "game.whoAnswered": "مين جاوب؟",
  "game.answered": "جاوب",
  "game.notYet": "لسه",
  "game.didntAnswer": "ما جاوبش",
  "game.you": "انت",

  // ===== شات الغرفة =====
  "chat.title": "شات الغرفة",
  "chat.placeholder": "اكتب رسالة...",
  "chat.send": "ابعت",
  "chat.empty": "لسه مفيش رسايل — ابدأ انت الكلام 👋",

  // ===== النتائج =====
  "leaderboard.finalResults": "النتائج النهائية",
  "leaderboard.champion": "البطل برصيد {score} نقطة!",
  "leaderboard.gameOver": "انتهت اللعبة!",
  "leaderboard.ranking": "ترتيب اللاعبين",
  "leaderboard.left": "(غادر)",
  "leaderboard.pointsSuffix": "نقطة",
  "leaderboard.playAgain": "لعب مرة أخرى",
  "leaderboard.waitingHost": "في انتظار المضيف (Host) لبدء جولة جديدة...",

  // ===== إعدادات الأوفلاين =====
  "setup.rounds": "عدد الجولات",
  "setup.roundsButton": "{count} جولات",
  "setup.category": "تصنيفات الأسئلة",
  "setup.categoryHint": "شغّل واقفل التصنيفات اللي عايزها — لازم واحد على الأقل يفضل شغال.",
  "setup.categoryAll": "الكل",
  "setup.categoryAllSub": "شغّل كل التصنيفات",
  "setup.availableWarning": "التصنيفات الشغالة فيها {available} أسئلة بس، فالمباراة هتبقى {effective} جولات.",
  "setup.questionTime": "وقت السؤال",

  // ===== اللعب الفردي =====
  "solo.title": "اللعب الفردي",
  "solo.subtitle": "جاوب على ألغاز الخدعة لوحدك، اجمع نقاط على قد سرعتك، وحاول تكسر أحسن نتيجة ليك.",
  "solo.bestScore": "أحسن نتيجة",
  "solo.bestStreak": "أطول سلسلة صح",
  "solo.accuracy": "دقة إجاباتك",
  "solo.start": "ابدأ التحدي",
  "solo.finalScore": "نتيجتك النهائية",
  "solo.newRecord": "رقم قياسي جديد!",
  "solo.bestScoreIs": "أحسن نتيجة ليك: {score} نقطة",
  "solo.correctAnswers": "إجابات صح",
  "solo.longestStreak": "أطول سلسلة",
  "solo.playAgain": "العب تاني",
  "solo.changeSettings": "غيّر الإعدادات",
  "solo.streakChip": "{streak} صح ورا بعض",
  "solo.seeResult": "شوف النتيجة",
  "solo.nextQuestion": "السؤال اللي بعده",

  // ===== نفس الجهاز =====
  "local.title": "نفس الجهاز",
  "local.subtitle": "العبوا كلكم على موبايل واحد: كل لاعب يجاوب على نفس السؤال في دوره، وبعدين نكشف مين وقع في الخدعة.",
  "local.start": "ابدأ المباراة",
  "local.playersCount": "اللاعبون ({count})",
  "local.playerPlaceholder": "لاعب {n}",
  "local.deletePlayer": "حذف اللاعب {n}",
  "local.addPlayer": "ضيف لاعب",
  "local.passPhone": "سلّم الموبايل لـ{name}",
  "local.firstTurn": "أنت أول واحد يجاوب على السؤال ده. محدش يبص!",
  "local.nextTurn": "دورك تجاوب على نفس السؤال. الاختيارات متلخبطة من جديد!",
  "local.imReady": "أنا {name}، يلا بينا",
  "local.correctCount": "({count} صح)",
  "local.playAgain": "العبوا تاني",
  "local.changePlayers": "غيّر اللاعبين أو الإعدادات",
  "local.answerCorrect": "إجابة صح",
  "local.answerWrong": "وقع في الخدعة",
  "local.answerTimeout": "الوقت خلص",
  "local.seeResults": "شوفوا النتيجة",
  "local.nextRound": "الجولة اللي بعدها",
  "local.turnLabel": "دور {name} — الوقت بيجري!",

  // ===== الحساب =====
  "auth.oneAccount": "حساب واحد لكل ألعاب ميكي (خدعة، Guess the Number...)",
  "auth.centralTitle": "تسجيل الدخول الموحّد",
  "auth.centralText": "الدخول بيتم من صفحة حسابات ألعاب ميكي الموحّدة — نفس الحساب لكل الألعاب، وهترجع هنا على طول بعدها.",
  "auth.redirectingCentral": "جاري تحويلك لصفحة تسجيل الدخول الموحّدة...",
  "auth.finishingSignIn": "جاري إتمام تسجيل الدخول...",
  "auth.linkInvalid": "رابط الدخول مش صالح أو انتهى. جرّب تسجل دخولك من جديد، أو اطلب رسالة تأكيد جديدة.",
  "auth.goSignIn": "الذهاب لتسجيل الدخول",
  "auth.handoffError": "رابط الدخول انتهى أو مش صالح. اطلب رابط جديد عشان ترجع لنفس الأوضة.",
  "auth.handoffRetry": "اطلب رابط دخول جديد",

  // ===== صفحة الغرفة =====
  "room.invalidCode": "كود الغرفة غير صالح. ارجع للصفحة الرئيسية وأنشئ غرفة جديدة أو أدخل كوداً صحيحاً.",
  "room.mustSignIn": "لازم تسجل دخول بحسابك الموحّد عشان تدخل الغرفة.",
  "room.redirectingToLogin": "جاري تحويلك لصفحة تسجيل الدخول الموحّدة...",
  "room.joining": "جاري دخول الغرفة...",
  "room.joiningTitle": "أنت تنضم إلى الغرفة",
  "room.nameLabel": "اكتب اسمك للانضمام",
  "room.namePlaceholder": "مثال: عمر",
  "room.enterRoom": "دخول الغرفة",
  "room.nameTooShort": "اكتب اسماً من حرفين على الأقل للدخول للغرفة.",
  "room.nameTooLong": "الحد الأقصى للاسم هو 20 حرفاً.",
  "room.setupNeeded": "يلزم إعداد متغيرات Supabase قبل بدء اللعب الجماعي المباشر.",
  "room.setupStep1Before": "انسخ الملف",
  "room.setupStep1Middle": "إلى",
  "room.setupStep2Before": "ضع قيم",
  "room.setupStep2Middle": "و",
  "room.setupStep3": "أعد تشغيل السيرفر ثم افتح الغرفة من جديد.",
  "room.closed": "الغرفة دي اتقفلت أو انتهت.",
  "room.unavailable": "الغرفة مش متاحة",
  "guest.title": "ادخل كضيف",
  "guest.subtitle": "من غير حساب — اكتب اسمك واختار صورة وادخل الروم على طول.",
  "guest.avatarLabel": "اختار صورتك",
  "guest.join": "ادخل الروم كضيف",
  "guest.signInInstead": "عندي حساب — سجل دخول",
  "guest.badge": "ضيف",
  "guest.kick": "طرد",
  "guest.regenerateInvite": "تجديد رابط الدعوة",
  "guest.revokeInvite": "إلغاء رابط الدعوة",
  "guest.inviteRevoked": "رابط الدعوة اتلغى — جدّده عشان تعمل QR جديد.",
  "guest.captchaChecking": "كابتشا مخفية: جارٍ التحقق إنك مش روبوت…",
  "guest.captchaVerified": "كابتشا مخفية: تم التحقق إنك مش روبوت",
  "guest.captchaFailed": "كابتشا مخفية: فشل التحقق إنك مش روبوت، عيد تحميل الصفحة",
  "guest.captchaReload": "عيد تحميل الصفحة",
  "guest.captchaWait": "جارٍ التحقق…",
  "guest.codeTitle": "ادخل بكود الروم",
  "guest.codeSubtitle": "من غير حساب — اكتب كود الروم واسمك واختار صورة وادخل على طول.",
  "guest.codeLabel": "كود الروم",
  "guest.createLocked": "لإنشاء روم سجل دخول",
  "guest.accountBenefit": "الحساب اختياري — بيحفظ نقطك وتاريخك وصورتك، وتقدر تعمل روم بنفسك.",
  "room.nameHintShort": "اكتب حرفين على الأقل ({count}/20)",
  "room.nameHintOk": "الاسم تمام ({count}/20)",
  "room.nameHintMax": "وصلت لآخر الاسم، 20 حرف (20/20)",
  "room.lateJoinBanner": "دخلت في نص الجولة — جاوب السؤال الحالي على طول، ونقطك تبدأ من هنا.",
  "room.end.kickedTitle": "الهوست طردك من الروم",
  "room.end.kickedBody": "حصل خير، ممكن ترجع تدخل الروم تاني عادي.",
  "room.end.fullTitle": "الروم مليانة",
  "room.end.fullBody": "الروم وصلت لآخرها (6 لاعبين). جرّب تاني، يمكن مكان يفضى.",
  "room.end.endedTitle": "الروم دي خلصت",
  "room.end.endedBody": "الروم اتقفلت أو انتهت. اطلب كود جديد من صاحبك أو اعمل روم جديدة.",
  "room.end.rejoin": "ارجع الروم",
  "room.end.retry": "جرّب تاني",

  // ===== صفحة الأوفلاين =====
  "offline.title": "مفيش نت دلوقتي — بس اللعب شغال!",
  "offline.subtitle": "الصفحة دي مش متخزنة على جهازك، لكن أنماط الأوفلاين جاهزة على طول:",
  "offline.playSolo": "العب فردي أوفلاين",
  "offline.playLocal": "العبوا على نفس الجهاز",

  // ===== أخطاء الغرف =====
  "error.room.notFound": "الغرفة دي مش موجودة، اتأكد من الكود وحاول تاني.",
  "error.room.full": "الغرفة كاملة العدد (6 لاعبين).",
  "error.room.expired": "رابط الغرفة ده انتهى، اطلب كود جديد من صاحبك.",
  "error.room.closed": "الغرفة دي اتقفلت.",
  "error.room.accountRequired": "لازم تسجل دخول الأول عشان تلعب أونلاين.",
  "error.room.hostOnly": "المضيف بس يقدر يعمل كده.",
  "error.room.alreadyAnswered": "إنت جاوبت خلاص في الجولة دي.",
  "error.room.roundClosed": "الجولة دي خلصت.",
  "error.room.lifelineUsed": "استخدمت كارت الخدعة خلاص.",
  "error.room.generic": "حصلت مشكلة في الاتصال، حاول تاني.",
  "error.room.inviteInvalid": "رابط الدعوة ده مش صالح، اطلب QR جديد من الهوست.",
  "error.room.inviteRevoked": "رابط الدعوة ده اتلغى أو اتجدد، اطلب QR جديد من الهوست.",
  "error.room.inviteExpired": "رابط الدعوة وصل لحد الدخول، اطلب من الهوست يجدده.",
  "error.room.captchaFailed": "التحقق فشل، حاول تاني.",
  "error.room.nameInvalid": "اكتب اسم من حرفين لـ 20 حرف.",
  "error.room.nameBlocked": "الاسم ده مش مسموح، اختار اسم تاني.",
  "error.room.banned": "الهوست طردك من الروم.",
  "error.room.rateLimited": "محاولات كتير، استنى شوية وحاول تاني.",
  "error.room.unavailable": "مش قادرين ندخلك الروم دي، اتأكد من الكود وحاول تاني.",

} as const;

const en: Record<DictKey, string> = {
  // ===== General =====
  "common.secondsShort": "s",
  "common.percent": "%",
  "common.plusPoints": "+{points} points",
  "common.zeroPoints": "+0 points",
  "common.points": "{points} points",
  "common.you": "You",
  "common.playerFallback": "Player",
  "common.hostLabel": "Room host",
  "common.roundOf": "Round {current} of {total}",
  "common.backHome": "Back to the home page",
  "common.backToHome": "Back to home",
  "common.backToOnline": "Back to online play",
  "common.home": "Home",
  "common.retry": "Try again",
  "common.dismiss": "Dismiss",
  "common.checkingAccount": "Checking your account...",
  "common.worksOffline": "Works fully offline",
  "common.tagline": "Fast riddles, smart tricks, and live battles with your friends!",
  "common.correct": "Brilliant answer!",
  "common.wrong": "You fell for the trick!",
  "common.timeUp": "Time's up!",
  "common.lifeline": "Trick card — remove two answers (once)",
  "common.lifelineUsed": "Trick card used",
  "common.timeLeft": "Time left",
  "common.showingFinal": "Showing the final results...",
  "common.nextRoundSoon": "Next round coming up...",

  // ===== Page titles =====
  "title.home": "Khed3a — The Fast Party Riddle Challenge",
  "title.online": "Play Online | Khed3a",
  "title.solo": "Solo Offline | Khed3a",
  "title.local": "Same Device Offline | Khed3a",
  "title.auth": "Sign In | Khed3a",
  "title.offline": "You're Offline | Khed3a",
  "title.room": "Game Room | Khed3a",

  // ===== Header =====
  "nav.modes": "Game modes",
  "nav.how": "How to play?",
  "nav.categories": "Categories",
  "nav.solo": "Solo",
  "nav.local": "Same device",
  "nav.sectionsAria": "Game sections",
  "nav.homeAria": "Khed3a — home page",
  "nav.signIn": "Sign in",
  "nav.signOut": "Sign out",
  "nav.playOnline": "Play online",
  "nav.openMenu": "Open menu",
  "nav.closeMenu": "Close menu",
  "nav.switchToEnglish": "Switch to English",
  "nav.switchToArabic": "التبديل للعربية",

  // ===== Landing =====
  "landing.inviteTitle": "You got an invite link to an online room!",
  "landing.inviteCode": "Room code:",
  "landing.enterRoom": "Enter the room",
  "landing.badgeFast": "A fast party riddle challenge",
  "landing.badgeOffline": "Offline play included — no internet needed",
  "landing.heroTitle": "Who will fall for the trick?",
  "landing.heroText":
    "Fast riddles and smart tricks, with a short timer per question that you choose yourself (10 to 30 seconds). Play solo and beat your best score, pass the phone to your friends on the same device, or create an online room and challenge them live.",
  "landing.startPlaying": "Start playing",
  "landing.playOnlineFriends": "Play online with friends",
  "landing.bestScore": "Your best solo score: {score} points — can you beat it?",
  "landing.demoTitle": "Try a quick question",
  "landing.demoTime": "15 seconds in the game",
  "landing.demoNext": "Try another question",
  "landing.lifelineTitle": "Trick card",
  "landing.lifelineText": "Once per match, remove two wrong answers and make it a 50/50.",
  "landing.speedTitle": "Speed = points",
  "landing.speedText": "A correct answer earns 500 to 1000 points depending on your speed.",
  "landing.modesTitle": "Game modes",
  "landing.modesSubtitle": "Pick the way that fits your hangout — two of them work with no internet at all.",
  "landing.offlineBadge": "Offline",
  "landing.liveBadge": "Live",
  "landing.soloTitle": "Solo",
  "landing.soloText":
    "Challenge yourself in quick rounds, earn points for your speed, and beat your best score. Your score is saved on your device.",
  "landing.soloCta": "Start the challenge",
  "landing.localTitle": "Same device",
  "landing.localText":
    "2 to 6 players on one phone: everyone answers the same question on their turn, then we reveal who fell for the trick.",
  "landing.localCta": "Play together",
  "landing.onlineTitle": "Online",
  "landing.onlineText":
    "Create a room with your unified account, send the code or invite link to your friends, and play head-to-head in real time from anywhere.",
  "landing.onlineCta": "Create a room",
  "landing.howTitle": "How to play?",
  "landing.howSubtitle": "The rules are simple — the questions are where the trick hides.",
  "landing.step1Title": "Read the question fast",
  "landing.step1Text":
    "Each question has a short timer you pick before the game (10 to 30 seconds), and the questions are built to trick anyone who answers without thinking.",
  "landing.step2Title": "Choose before time runs out",
  "landing.step2Text":
    "Pick one of four answers. Not sure? Use the trick card once to remove two wrong answers.",
  "landing.step3Title": "Faster wins more",
  "landing.step3Text": "A fast correct answer earns up to 1000 points, and after each question we explain where the trick was.",
  "landing.categoriesTitle": "Question categories",
  "landing.categoriesSubtitle": "{count} questions in 4 categories — tap any category to start with it right away.",
  "landing.categoryQuestions": "{count} questions",
  "landing.footerText": "Khed3a — fast riddles and smart tricks to play solo or with friends, online or offline.",
  "landing.footerByMickey": "More games & projects by M1ckey",

  // ===== Online page =====
  "home.badge": "Instant multiplayer",
  "home.gateTitle": "Online play needs an account",
  "home.gateText":
    "Sign in with your unified M1ckey games account to create a room or join your friends' room — the same account works in Khed3a, Guess the Number, and the other games. Solo and same-device play work without an account.",
  "home.signIn": "Sign in",
  "home.signUp": "Create a new account",
  "home.nicknameLabel": "Your in-game name",
  "home.nicknamePlaceholder": "e.g. Ahmed, Sara, The Tricky Mind...",
  "home.createRoom": "Create a new room",
  "home.creatingRoom": "Creating the room...",
  "home.orJoin": "or join an existing room",
  "home.join": "Join",
  "home.roomCodeAria": "Room code",
  "home.nameTooShort": "Enter a name of at least 2 characters to continue.",
  "home.nameTooLong": "That name is too long — 20 characters max.",
  "home.codeLength": "The room code must be {length} letters or digits.",
  "home.devNote":
    "Developer note: add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local to enable live multiplayer.",
  "home.featureTime": "10–30 seconds",
  "home.featureTimeSub": "per question",
  "home.featureLifeline": "Trick card",
  "home.featureLifelineSub": "remove two answers",
  "home.featureSpeed": "Speed wins",
  "home.featureSpeedSub": "double points",
  "home.noNet": "No internet? Or want to play without rooms?",
  "home.soloOffline": "Solo offline",
  "home.localOffline": "Same device with friends",

  // ===== Lobby =====
  "lobby.shareCode": "Share the room code with your friends",
  "lobby.copyCode": "Copy code",
  "lobby.copiedCode": "Code copied",
  "lobby.copyLink": "Copy invite link",
  "lobby.qrCaption": "Scan with your phone camera to join instantly",
  "lobby.qrAlt": "QR code to join room",
  "lobby.copiedLink": "Link copied",
  "lobby.playersTitle": "Players in the room",
  "lobby.playersCountOne": "{count} player",
  "lobby.playersCountMany": "{count} players",
  "lobby.loadingPlayers": "Loading the player list...",
  "lobby.connected": "Connected",
  "lobby.connecting": "Connecting...",
  "lobby.disconnected": "Offline",
  "lobby.leaveRoom": "Leave room",
  "lobby.exit": "Exit",
  "lobby.settingsTitle": "Round settings",
  "lobby.roundsLabel": "Number of rounds",
  "lobby.availableNow": "Available now: {count} {unit}",
  "lobby.riddleOne": "riddle",
  "lobby.riddlesMany": "riddles",
  "lobby.roundsButton": "{count} rounds",
  "lobby.roundsWarning":
    "There are currently {available} {unit} in the switched-on categories, so {effective} {roundsUnit} will be played automatically until more are added.",
  "lobby.questionOne": "question",
  "lobby.questionsMany": "questions",
  "lobby.roundOne": "round",
  "lobby.roundsMany": "rounds",
  "lobby.categoryLabel": "Question categories",
  "lobby.categoryHint": "Toggle the categories you want — at least one must stay on.",
  "lobby.categoryAll": "All",
  "lobby.categoryAllSummary": "All (mixed challenge)",
  "lobby.questionTime": "Question time",
  "lobby.startGame": "Start the game",
  "lobby.summaryQuestionTime": "Question time",
  "lobby.waitingHost": "Waiting for the host to start the game...",

  // ===== Game screen =====
  "game.leave": "Leave",
  "game.waitingOthers": "Waiting for the other players...",
  "game.answeredAria": "Players who answered",
  "game.whoAnswered": "Who answered?",
  "game.answered": "Answered",
  "game.notYet": "Not yet",
  "game.didntAnswer": "No answer",
  "game.you": "You",

  // ===== Room chat =====
  "chat.title": "Room chat",
  "chat.placeholder": "Type a message...",
  "chat.send": "Send",
  "chat.empty": "No messages yet — say hi 👋",

  // ===== Leaderboard =====
  "leaderboard.finalResults": "Final results",
  "leaderboard.champion": "Champion with {score} points!",
  "leaderboard.gameOver": "Game over!",
  "leaderboard.ranking": "Player rankings",
  "leaderboard.left": "(left)",
  "leaderboard.pointsSuffix": "points",
  "leaderboard.playAgain": "Play again",
  "leaderboard.waitingHost": "Waiting for the host to start a new round...",

  // ===== Offline setup =====
  "setup.rounds": "Number of rounds",
  "setup.roundsButton": "{count} rounds",
  "setup.category": "Question categories",
  "setup.categoryHint": "Toggle the categories you want — at least one must stay on.",
  "setup.categoryAll": "All",
  "setup.categoryAllSub": "Switch every category on",
  "setup.availableWarning": "The switched-on categories have only {available} questions, so the match will be {effective} rounds.",
  "setup.questionTime": "Question time",

  // ===== Solo =====
  "solo.title": "Solo",
  "solo.subtitle": "Answer Khed3a's riddles on your own, earn points for your speed, and try to beat your best score.",
  "solo.bestScore": "Best score",
  "solo.bestStreak": "Longest streak",
  "solo.accuracy": "Your accuracy",
  "solo.start": "Start the challenge",
  "solo.finalScore": "Your final score",
  "solo.newRecord": "New record!",
  "solo.bestScoreIs": "Your best score: {score} points",
  "solo.correctAnswers": "Correct answers",
  "solo.longestStreak": "Longest streak",
  "solo.playAgain": "Play again",
  "solo.changeSettings": "Change settings",
  "solo.streakChip": "{streak} correct in a row",
  "solo.seeResult": "See the result",
  "solo.nextQuestion": "Next question",

  // ===== Same device =====
  "local.title": "Same device",
  "local.subtitle": "Play together on one phone: each player answers the same question on their turn, then we reveal who fell for the trick.",
  "local.start": "Start the match",
  "local.playersCount": "Players ({count})",
  "local.playerPlaceholder": "Player {n}",
  "local.deletePlayer": "Remove player {n}",
  "local.addPlayer": "Add a player",
  "local.passPhone": "Pass the phone to {name}",
  "local.firstTurn": "You're the first to answer this question. No peeking!",
  "local.nextTurn": "Your turn to answer the same question. The options are reshuffled!",
  "local.imReady": "I'm {name}, let's go",
  "local.correctCount": "({count} correct)",
  "local.playAgain": "Play again",
  "local.changePlayers": "Change players or settings",
  "local.answerCorrect": "Correct",
  "local.answerWrong": "Fell for the trick",
  "local.answerTimeout": "Time ran out",
  "local.seeResults": "See the results",
  "local.nextRound": "Next round",
  "local.turnLabel": "{name}'s turn — the clock is ticking!",

  // ===== Auth =====
  "auth.oneAccount": "One account for all of M1ckey's games (Khed3a, Guess the Number...)",
  "auth.centralTitle": "Unified sign-in",
  "auth.centralText": "Sign-in happens on the unified M1ckey games accounts page — one account for every game, and you will land right back here.",
  "auth.redirectingCentral": "Redirecting you to the unified sign-in page...",
  "auth.finishingSignIn": "Finishing sign-in...",
  "auth.linkInvalid": "This sign-in link is invalid or expired. Try signing in again, or request a new confirmation email.",
  "auth.goSignIn": "Go to sign in",
  "auth.handoffError": "This sign-in link expired or is invalid. Get a new link to return to the same room.",
  "auth.handoffRetry": "Get a new sign-in link",

  // ===== Room page =====
  "room.invalidCode": "This room code is invalid. Go back home and create a new room or enter a correct code.",
  "room.mustSignIn": "You need to sign in with your unified account to enter the room.",
  "room.redirectingToLogin": "Redirecting you to the unified sign-in page...",
  "room.joining": "Joining the room...",
  "room.joiningTitle": "You're joining room",
  "room.nameLabel": "Enter your name to join",
  "room.namePlaceholder": "e.g. Omar",
  "room.enterRoom": "Enter the room",
  "room.nameTooShort": "Enter a name of at least 2 characters to join the room.",
  "room.nameTooLong": "Names can be at most 20 characters.",
  "room.setupNeeded": "Supabase environment variables must be set up before live multiplayer can start.",
  "room.setupStep1Before": "Copy the file",
  "room.setupStep1Middle": "to",
  "room.setupStep2Before": "Set the values of",
  "room.setupStep2Middle": "and",
  "room.setupStep3": "Restart the server, then open the room again.",
  "room.closed": "This room is closed or expired.",
  "room.unavailable": "Room unavailable",
  "guest.title": "Join as guest",
  "guest.subtitle": "No account needed — pick a name and picture and jump straight in.",
  "guest.avatarLabel": "Pick your picture",
  "guest.join": "Join room as guest",
  "guest.signInInstead": "I have an account — sign in",
  "guest.badge": "Guest",
  "guest.kick": "Kick",
  "guest.regenerateInvite": "Regenerate invite link",
  "guest.revokeInvite": "Revoke invite link",
  "guest.inviteRevoked": "Invite link revoked — regenerate it for a new QR.",
  "guest.captchaChecking": "Hidden captcha: checking you're not a robot…",
  "guest.captchaVerified": "Hidden captcha: verified, you're not a robot",
  "guest.captchaFailed": "Hidden captcha: verification failed, reload the page",
  "guest.captchaReload": "Reload the page",
  "guest.captchaWait": "Checking…",
  "guest.codeTitle": "Join with a room code",
  "guest.codeSubtitle": "No account needed — type the room code, your name, pick a picture, and jump in.",
  "guest.codeLabel": "Room code",
  "guest.createLocked": "Sign in to create a room",
  "guest.accountBenefit": "An account is optional — it saves your points, history and picture, and lets you create your own room.",
  "room.nameHintShort": "At least 2 characters ({count}/20)",
  "room.nameHintOk": "Name looks good ({count}/20)",
  "room.nameHintMax": "That's the 20-character limit (20/20)",
  "room.lateJoinBanner": "You joined mid-game — answer the current question right away; your points start from here.",
  "room.end.kickedTitle": "The host kicked you from the room",
  "room.end.kickedBody": "No hard feelings — you can join the room again.",
  "room.end.fullTitle": "The room is full",
  "room.end.fullBody": "The room is at its limit (6 players). Try again — a spot may open up.",
  "room.end.endedTitle": "This room has ended",
  "room.end.endedBody": "The room was closed or expired. Ask your friend for a new code or create a new room.",
  "room.end.rejoin": "Rejoin the room",
  "room.end.retry": "Try again",

  // ===== Offline page =====
  "offline.title": "No internet right now — but the game still works!",
  "offline.subtitle": "This page isn't saved on your device, but the offline modes are always ready:",
  "offline.playSolo": "Play solo offline",
  "offline.playLocal": "Play on the same device",

  // ===== Room errors =====
  "error.room.notFound": "This room doesn't exist — check the code and try again.",
  "error.room.full": "The room is full (6 players).",
  "error.room.expired": "This room link has expired — ask your friend for a new code.",
  "error.room.closed": "This room has been closed.",
  "error.room.accountRequired": "You need to sign in first to play online.",
  "error.room.hostOnly": "Only the host can do that.",
  "error.room.alreadyAnswered": "You already answered this round.",
  "error.room.roundClosed": "This round is over.",
  "error.room.lifelineUsed": "You've already used the trick card.",
  "error.room.generic": "Something went wrong with the connection — try again.",
  "error.room.inviteInvalid": "This invite link isn't valid — ask the host for a new QR.",
  "error.room.inviteRevoked": "This invite link was revoked or regenerated — ask the host for a new QR.",
  "error.room.inviteExpired": "This invite reached its join limit — ask the host to regenerate it.",
  "error.room.captchaFailed": "Verification failed — try again.",
  "error.room.nameInvalid": "Enter a name of 2–20 characters.",
  "error.room.nameBlocked": "That name isn't allowed — pick another one.",
  "error.room.banned": "The host kicked you from the room.",
  "error.room.rateLimited": "Too many attempts — wait a bit and try again.",
  "error.room.unavailable": "We could not join that room — check the code and try again.",

};

export function translate(lang: Lang, key: DictKey, vars?: TranslateVars): string {
  const dict = lang === "en" ? en : ar;
  let text: string = dict[key] ?? ar[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

function titleKeyForPath(pathname: string): DictKey {
  if (pathname === "/") return "title.home";
  if (pathname.startsWith("/online")) return "title.online";
  if (pathname.startsWith("/solo")) return "title.solo";
  if (pathname.startsWith("/local")) return "title.local";
  if (pathname.startsWith("/auth")) return "title.auth";
  if (pathname.startsWith("/offline")) return "title.offline";
  if (pathname.startsWith("/room")) return "title.room";
  return "title.home";
}

export interface LanguageContextValue {
  lang: Lang;
  dir: "rtl" | "ltr";
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: DictKey, vars?: TranslateVars) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "ar",
  dir: "rtl",
  setLang: () => undefined,
  toggleLang: () => undefined,
  t: (key, vars) => translate("ar", key, vars),
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");
  const pathname = usePathname();

  // قراءة اللغة المحفوظة بعد الترطيب فقط (الخادم يعرض العربية دائماً).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "en" || saved === "ar") {
        setLangState(saved);
      }
    } catch {
      // localStorage غير متاح — نبقى على العربية
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = translate(lang, titleKeyForPath(pathname ?? "/"));
  }, [lang, pathname]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // تجاهل فشل الحفظ
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === "ar" ? "en" : "ar");
  }, [lang, setLang]);

  const t = useCallback(
    (key: DictKey, vars?: TranslateVars) => translate(lang, key, vars),
    [lang]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      setLang,
      toggleLang,
      t,
    }),
    [lang, setLang, toggleLang, t]
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
}

export function useLang(): LanguageContextValue {
  return useContext(LanguageContext);
}
