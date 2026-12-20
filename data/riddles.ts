export type RiddleCategory = "logic" | "pattern" | "detective" | "emoji";

export interface Riddle {
  id: string;
  category: RiddleCategory;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CategoryMeta {
  id: RiddleCategory;
  label: string;
  shortLabel: string;
  emoji: string;
  description: string;
}

export const CATEGORY_LIST: CategoryMeta[] = [
  {
    id: "logic",
    label: "منطق وخدع",
    shortLabel: "منطق",
    emoji: "🧠",
    description: "ألغاز ذكاء تحتاج تركيز قبل التسرع",
  },
  {
    id: "pattern",
    label: "أنماط وتسلسل",
    shortLabel: "أنماط",
    emoji: "🔢",
    description: "اكتشف القاعدة المخفية في السلسلة",
  },
  {
    id: "detective",
    label: "تحقيق وكشف كذب",
    shortLabel: "تحقيق",
    emoji: "🕵️",
    description: "التفاصيل الصغيرة هي مفتاح الحل",
  },
  {
    id: "emoji",
    label: "شفرة الإيموجي",
    shortLabel: "إيموجي",
    emoji: "😎",
    description: "خمّن المثل أو المعنى من الرموز",
  },
];

export const CATEGORY_MAP: Record<RiddleCategory, CategoryMeta> =
  CATEGORY_LIST.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<RiddleCategory, CategoryMeta>
  );

/**
 * 4 أسئلة تجريبية (واحد من كل تصنيف).
 * يمكنك إضافة المزيد من الأسئلة مباشرة داخل هذه المصفوفة بنفس الهيكل.
 */
export const RIDDLES: Riddle[] = [
  {
    id: "logic-1",
    category: "logic",
    question:
      "أنت في سباق جري، وتجاوزت للتو المتسابق الذي كان في المركز الثاني. في أي مركز أصبحت الآن؟",
    options: ["المركز الأول", "المركز الثاني", "المركز الثالث", "المركز الرابع"],
    correctIndex: 1,
    explanation:
      "عندما تتجاوز صاحب المركز الثاني، فأنت تأخذ مكانه مباشرة وتصبح في المركز الثاني — وليس الأول لأن المتسابق الأول ما زال أمامك!",
  },
  {
    id: "pattern-1",
    category: "pattern",
    question: "ما هو الرقم التالي في هذا التسلسل؟  2 ، 6 ، 12 ، 20 ، 30 ، ؟",
    options: ["38", "40", "42", "44"],
    correctIndex: 2,
    explanation:
      "الفرق بين كل رقمين متتاليين يزيد بمقدار 2 في كل مرة: (+4، +6، +8، +10، ثم +12)، لذا 30 + 12 = 42.",
  },
  {
    id: "detective-1",
    category: "detective",
    question:
      "أخبر المشتبه به المحقق أنه وجد الرسالة السرية مخبأة بين الصفحتين 55 و56 في أحد الكتب، لكن المحقق عرف فوراً أنه يكذب. لماذا؟",
    options: [
      "الكتاب لا يحتوي على أكثر من 50 صفحة",
      "الرسالة كانت مكتوبة بالحبر السري",
      "الصفحتان 55 و56 وجهان لورقة واحدة",
      "لا يمكن فتح كتاب بهذا الحجم بيد واحدة",
    ],
    correctIndex: 2,
    explanation:
      "في الكتب المطبوعة، الصفحة الفردية (55) والصفحة الزوجية التي تليها (56) هما الوجه والظهر لنفس الورقة، فلا يمكن إخفاء أي شيء بينهما!",
  },
  {
    id: "emoji-1",
    category: "emoji",
    question: "أي مثل أو حكمة شهيرة تمثلها هذه الرموز؟  ⏰ + 💰",
    options: [
      "الوقت كالسيف",
      "الوقت من ذهب",
      "المال لا يشتري السعادة",
      "التأخير يضيع الفرص",
    ],
    correctIndex: 1,
    explanation:
      "الساعة تشير إلى الوقت والرموز المالية ترمز للثروة والذهب، فيكون المعنى المباشر: «الوقت من ذهب».",
  },
];
