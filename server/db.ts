import fs from "fs";
import path from "path";
import crypto from "crypto";
import { 
  User, 
  UserRole,
  LearningDomain, 
  Competency, 
  Question, 
  Assessment, 
  AssessmentResult, 
  AssessmentTemplate,
  SkillGap, 
  LearningResource, 
  Recommendation, 
  Material, 
  Quiz, 
  QuizAttempt,
  ProgressSummary,
  QuizQuestion,
  AIGenerationLog,
  AITutorConversation,
  FeatureFlags,
  StudentAssessmentReport,
  CourseSyllabusModule,
  StudentTutorContext,
  TutorAssessmentSummary,
  TutorMissedQuestionSummary
} from "../src/types";
import { isAnswerCorrect, resolveCorrectAnswerText } from "../src/lib/grading";
import type { EarnedBadgeRecord, StudentMasterySnapshot } from "./mastery/mastery.types";
import type {
  StudyTask,
  StudyGoal,
  StudySession,
  StudyReminder
} from "../src/types";

const DB_PATH = path.join(process.cwd(), "db.json");

export interface DatabaseSchema {
  users: User[];
  domains: LearningDomain[];
  competencies: Competency[];
  questions: Question[];
  assessmentTemplates: AssessmentTemplate[];
  assessments: Assessment[];
  assessmentResults: AssessmentResult[];
  skillGaps: SkillGap[];
  learningResources: LearningResource[];
  recommendations: Recommendation[];
  materials: Material[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  aiGenerationLogs: AIGenerationLog[];
  aiTutorConversations: AITutorConversation[];
  featureFlags: FeatureFlags;
  earnedBadges?: EarnedBadgeRecord[];
  masterySnapshots?: StudentMasterySnapshot[];
  studyTasks?: StudyTask[];
  studyGoals?: StudyGoal[];
  studySessions?: StudySession[];
  studyReminders?: StudyReminder[];
}

const SCRYPT_KEY_LENGTH = 64;
const LEGACY_SHA256_RE = /^[a-f0-9]{64}$/i;

export function makeSecureId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(9).toString("hex")}`;
}

export function hashPassword(pwd: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(pwd), salt, SCRYPT_KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(
  pwd: string,
  storedHash: string
): { valid: boolean; needsRehash: boolean } {
  if (!pwd || !storedHash) return { valid: false, needsRehash: false };

  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return { valid: false, needsRehash: false };
    try {
      const derived = crypto.scryptSync(String(pwd), salt, SCRYPT_KEY_LENGTH);
      const expected = Buffer.from(expectedHex, "hex");
      if (derived.length !== expected.length) return { valid: false, needsRehash: false };
      return { valid: crypto.timingSafeEqual(derived, expected), needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Backward-compatible verification of legacy unsalted SHA-256 hashes (upgraded on success)
  if (LEGACY_SHA256_RE.test(storedHash)) {
    const incoming = crypto.createHash("sha256").update(String(pwd)).digest();
    const expected = Buffer.from(storedHash, "hex");
    if (incoming.length === expected.length && crypto.timingSafeEqual(incoming, expected)) {
      return { valid: true, needsRehash: true };
    }
  }

  return { valid: false, needsRehash: false };
}

function isDemoSeedEnabled(): boolean {
  if (process.env.ENABLE_DEMO_SEED === "true") return true;
  return process.env.NODE_ENV !== "production";
}

const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  enableAIAssessments: true,
  enableAITutor: true,
  enableAIQuizStudio: true,
  enableStrictProctoring: true,
  enableFreePracticeSources: true,
  enableStudentRegistration: true,
  enablePeerDiscussions: true
};

const DEFAULT_USERS: User[] = [
  {
    id: "admin-root",
    email: "admin@skillgap.ai",
    name: "System Administrator",
    role: "admin",
    passwordHash: hashPassword("admin123"),
    createdAt: new Date().toISOString(),
    learningPreferences: "Full admin privileged access to curriculum, exams, and settings."
  },
  {
    id: "teacher-1",
    email: "teacher@skillgap.ai",
    name: "Prof. Sarah Jenkins",
    role: "teacher",
    passwordHash: hashPassword("teacher123"),
    createdAt: new Date().toISOString(),
    learningPreferences: "Senior Curriculum Director & Assessment Specialist"
  },
  {
    id: "student-demo",
    email: "vishnutech10@gmail.com",
    name: "Demo Student",
    role: "student",
    passwordHash: hashPassword("vishnu12@#3"),
    createdAt: new Date().toISOString(),
    learningPreferences: "I prefer step-by-step documentation, interactive quizzes, and short video tutorials."
  },
  {
    id: "student-darika",
    email: "darika@gmail.com",
    name: "Darika",
    role: "student",
    passwordHash: hashPassword("student123"),
    createdAt: new Date().toISOString(),
    learningPreferences: "I prefer interactive assessments and coding sandbox projects."
  }
];

const DEFAULT_DOMAINS: LearningDomain[] = [
  {
    id: "domain-python",
    name: "Python Programming",
    description: "Master Python fundamentals, control flow, functions, object-oriented design, and robust exception handling.",
    createdAt: new Date().toISOString(),
    deadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    instructor: "Prof. Sarah Jenkins",
    status: "active",
    enrolledStudentsCount: 28
  },
  {
    id: "domain-webdev",
    name: "Full-Stack Web Development",
    description: "Learn HTML/CSS layouts, modern JavaScript, frontend React application development, backend Express APIs, and databases.",
    createdAt: new Date().toISOString(),
    deadline: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    instructor: "Alex Rivera",
    status: "active",
    enrolledStudentsCount: 34
  },
  {
    id: "domain-dsa",
    name: "Data Structures & Algorithms",
    description: "Asymptotic notation, arrays, linked lists, binary search trees, sorting, recursion, dynamic programming, and graphs.",
    createdAt: new Date().toISOString(),
    deadline: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    instructor: "Dr. Marcus Vance",
    status: "active",
    enrolledStudentsCount: 19
  }
];

const DEFAULT_COMPETENCIES: Competency[] = [
  // Python Competencies
  { id: "comp-py-fund", domainId: "domain-python", name: "Python Basics & Variables", description: "Variables, primitive data types (integers, strings, booleans, floats), and core mathematical operators." },
  { id: "comp-py-flow", domainId: "domain-python", name: "Control Flow & Loops", description: "Conditional statements (if-elif-else) and loop structures (for, while) with break/continue." },
  { id: "comp-py-func", domainId: "domain-python", name: "Functions & Scope", description: "Defining functions, arguments (*args, **kwargs), return values, scope rules (LEGB), and lambda expressions." },
  { id: "comp-py-oop", domainId: "domain-python", name: "Object-Oriented Programming (OOP)", description: "Classes, object instantiation, constructors, inheritance, polymorphism, and encapsulation." },
  { id: "comp-py-exceptions", domainId: "domain-python", name: "Exception & File Handling", description: "Robust exception handling (try-except-finally) and reading/writing text/JSON files securely." },

  // WebDev Competencies
  { id: "comp-web-htmlcss", domainId: "domain-webdev", name: "HTML & CSS Layouts", description: "Semantic tags, box model, layouts using Flexbox/CSS Grid, and mobile-first responsive design." },
  { id: "comp-web-js", domainId: "domain-webdev", name: "JavaScript Basics (ES6+)", description: "Variables (let/const), arrow functions, array methods (map/filter/reduce), promises, async/await, and DOM manipulation." },
  { id: "comp-web-react", domainId: "domain-webdev", name: "React Components & Hooks", description: "Functional components, props, state management (useState), lifecycle handling (useEffect), and custom hooks." },
  { id: "comp-web-backend", domainId: "domain-webdev", name: "Backend APIs & Express", description: "Creating web servers with Express, RESTful endpoints, routing, parsing request bodies, and CORS." },
  { id: "comp-web-db", domainId: "domain-webdev", name: "Database & SQL Foundations", description: "Relational database design, table schemas, primary/foreign keys, and basic SQL commands (SELECT, INSERT, JOIN)." },

  // DSA Competencies
  { id: "comp-dsa-complexity", domainId: "domain-dsa", name: "Time & Space Complexity", description: "Big-O notation, asymptotic analysis, worst-case, best-case, and amortized runtime." },
  { id: "comp-dsa-arrays", domainId: "domain-dsa", name: "Arrays & Strings", description: "Sliding window, two-pointer techniques, prefix sums, and string matching algorithms." },
  { id: "comp-dsa-trees", domainId: "domain-dsa", name: "Trees & Binary Search", description: "Binary tree traversals (inorder, preorder, postorder), binary search trees, and heap properties." }
];

const DEFAULT_RESOURCES: LearningResource[] = [
  // Python Resources
  {
    id: "res-py-fund-1",
    title: "Official Python Tutorial: Introduction",
    description: "Read the official Python introduction covering numbers, strings, and lists.",
    resourceType: "documentation",
    source: "python.org",
    url: "https://docs.python.org/3/tutorial/introduction.html",
    domainId: "domain-python",
    competencyId: "comp-py-fund",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-py-flow-1",
    title: "Python Control Flow Guide",
    description: "Detailed walk-through of Python conditional statements and loop statements.",
    resourceType: "tutorial",
    source: "Real Python",
    url: "https://realpython.com/python-conditional-statements/",
    domainId: "domain-python",
    competencyId: "comp-py-flow",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-py-func-1",
    title: "Defining Functions in Python",
    description: "Learn how to write clean, reusable modular functions, arguments, and return types.",
    resourceType: "article",
    source: "W3Schools",
    url: "https://www.w3schools.com/python/python_functions.asp",
    domainId: "domain-python",
    competencyId: "comp-py-func",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-py-oop-1",
    title: "Introduction to OOP in Python",
    description: "Master OOP principles: classes, objects, inheritance, and encapsulation with coding exercises.",
    resourceType: "tutorial",
    source: "Real Python",
    url: "https://realpython.com/python3-object-oriented-programming/",
    domainId: "domain-python",
    competencyId: "comp-py-oop",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-py-except-1",
    title: "Errors and Exceptions Handling in Python",
    description: "Master debugging and exceptions with Python's standard try-except blocks.",
    resourceType: "documentation",
    source: "python.org",
    url: "https://docs.python.org/3/tutorial/errors.html",
    domainId: "domain-python",
    competencyId: "comp-py-exceptions",
    createdAt: new Date().toISOString()
  },

  // WebDev Resources
  {
    id: "res-web-htmlcss-1",
    title: "A Complete Guide to Flexbox",
    description: "Deep dive into CSS Flexbox properties with comprehensive visual guides.",
    resourceType: "article",
    source: "CSS-Tricks",
    url: "https://css-tricks.com/snippets/css/a-guide-to-flexbox/",
    domainId: "domain-webdev",
    competencyId: "comp-web-htmlcss",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-web-js-1",
    title: "MDN: JavaScript Async/Await",
    description: "A comprehensive guide to asynchronous programming using modern JavaScript Promises.",
    resourceType: "documentation",
    source: "MDN Web Docs",
    url: "https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Asynchronous/Promises",
    domainId: "domain-webdev",
    competencyId: "comp-web-js",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-web-react-1",
    title: "React Official Docs: Managing State",
    description: "Learn how to think in React and manage complex states using standard built-in hooks.",
    resourceType: "documentation",
    source: "React Dev",
    url: "https://react.dev/learn/managing-state",
    domainId: "domain-webdev",
    competencyId: "comp-web-react",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-web-express-1",
    title: "Building REST APIs with Express",
    description: "A step-by-step tutorial on setting up routes, handling requests, and responding with JSON.",
    resourceType: "tutorial",
    source: "LogRocket",
    url: "https://blog.logrocket.com/build-rest-api-node-express-typescript/",
    domainId: "domain-webdev",
    competencyId: "comp-web-backend",
    createdAt: new Date().toISOString()
  },
  {
    id: "res-web-db-1",
    title: "Intro to Relational Databases and SQL",
    description: "Learn how SQL works, how relationships are modeled, and standard JOIN query syntax.",
    resourceType: "video",
    source: "freeCodeCamp",
    url: "https://www.youtube.com/watch?v=HXV3zeQKqGY",
    domainId: "domain-webdev",
    competencyId: "comp-web-db",
    createdAt: new Date().toISOString()
  }
];

const DEFAULT_QUESTIONS: Question[] = [
  // Python - Basics (comp-py-fund)
  {
    id: "q-py-fund-1",
    assessmentId: "seed-pool",
    competencyId: "comp-py-fund",
    questionText: "What will be the output of `print(type(5 / 2))` in Python 3?",
    questionType: "mcq",
    options: ["<class 'int'>", "<class 'float'>", "<class 'double'>", "<class 'complex'>"],
    correctAnswer: "<class 'float'>",
    explanation: "In Python 3, the `/` operator performs float division, so `5 / 2` yields `2.5`, which is a float. Floor division `5 // 2` would yield an integer.",
    difficulty: "beginner"
  },
  {
    id: "q-py-fund-2",
    assessmentId: "seed-pool",
    competencyId: "comp-py-fund",
    questionText: "Which of the following is an invalid variable name in Python?",
    questionType: "mcq",
    options: ["_my_var", "myVar2", "2myVar", "my_var_abc"],
    correctAnswer: "2myVar",
    explanation: "Variable names in Python cannot start with a digit. They must start with a letter or an underscore.",
    difficulty: "beginner"
  },

  // Python - Control Flow (comp-py-flow)
  {
    id: "q-py-flow-1",
    assessmentId: "seed-pool",
    competencyId: "comp-py-flow",
    questionText: "What is the output of the following loop?\n```python\nfor i in range(1, 5):\n    if i == 3:\n        break\n    print(i, end='')\n```",
    questionType: "mcq",
    options: ["1234", "123", "12", "124"],
    correctAnswer: "12",
    explanation: "The loop iterates through 1, 2, 3, 4. When `i` equals 3, the `break` statement terminates the loop immediately. Hence, only 1 and 2 are printed.",
    difficulty: "intermediate"
  },
  {
    id: "q-py-flow-2",
    assessmentId: "seed-pool",
    competencyId: "comp-py-flow",
    questionText: "What does the `continue` statement do inside a loop in Python?",
    questionType: "mcq",
    options: [
      "Stops the loop completely",
      "Skips the rest of the current iteration and jumps to the next iteration",
      "Exits the current function",
      "Repeats the current iteration once more"
    ],
    correctAnswer: "Skips the rest of the current iteration and jumps to the next iteration",
    explanation: "The `continue` statement skips all remaining expressions inside the current loop iteration and moves the execution thread back to the loop's start for the next item.",
    difficulty: "beginner"
  },

  // Python - Functions (comp-py-func)
  {
    id: "q-py-func-1",
    assessmentId: "seed-pool",
    competencyId: "comp-py-func",
    questionText: "In Python, how is local/global scope evaluated when resolving variable names? (Order of evaluation)",
    questionType: "mcq",
    options: [
      "Global, Enclosing, Local, Built-in",
      "Local, Enclosing, Global, Built-in (LEGB)",
      "Local, Global, Built-in, Enclosing",
      "Built-in, Global, Enclosing, Local"
    ],
    correctAnswer: "Local, Enclosing, Global, Built-in (LEGB)",
    explanation: "Python looks up variables in the LEGB rule order: Local (L), Enclosing (E), Global (G), and Built-in (B).",
    difficulty: "intermediate"
  },
  {
    id: "q-py-func-2",
    assessmentId: "seed-pool",
    competencyId: "comp-py-func",
    questionText: "What is the output of this Python code?\n```python\nfunc = lambda x, y: x * y\nprint(func(4, 5))\n```",
    questionType: "mcq",
    options: ["9", "20", "44444", "Error"],
    correctAnswer: "20",
    explanation: "Lambda expressions are short anonymous functions. The lambda here accepts two variables, x and y, and returns their multiplication. 4 * 5 = 20.",
    difficulty: "intermediate"
  },

  // Python - OOP (comp-py-oop)
  {
    id: "q-py-oop-1",
    assessmentId: "seed-pool",
    competencyId: "comp-py-oop",
    questionText: "Which keyword or method represents Python's constructor in a class declaration?",
    questionType: "mcq",
    options: ["__init__", "constructor", "new", "init"],
    correctAnswer: "__init__",
    explanation: "The custom double-underscore method `__init__` acts as Python's initializer/constructor and runs automatically when an instance of a class is created.",
    difficulty: "beginner"
  },
  {
    id: "q-py-oop-2",
    assessmentId: "seed-pool",
    competencyId: "comp-py-oop",
    questionText: "How does multiple inheritance handle method resolution in Python?",
    questionType: "mcq",
    options: [
      "It raises a syntax error",
      "Using Method Resolution Order (MRO) via the C3 linearization algorithm",
      "By randomly selecting a parent method",
      "By always choosing the parent method that comes first alphabetically"
    ],
    correctAnswer: "Using Method Resolution Order (MRO) via the C3 linearization algorithm",
    explanation: "Python implements Method Resolution Order (MRO) calculated via the C3 Linearization algorithm to safely resolve overlapping attributes in multiple inheritance hierarchies.",
    difficulty: "advanced"
  },

  // Python - Exceptions (comp-py-exceptions)
  {
    id: "q-py-exc-1",
    assessmentId: "seed-pool",
    competencyId: "comp-py-exceptions",
    questionText: "Which block in Python always executes regardless of whether an exception was raised or handled?",
    questionType: "mcq",
    options: ["try", "except", "finally", "else"],
    correctAnswer: "finally",
    explanation: "The `finally` block is executed unconditionally after `try` and any `except`/`else` clauses, making it ideal for cleaning up resources such as database connections or file descriptors.",
    difficulty: "beginner"
  },

  // WebDev - HTML & CSS (comp-web-htmlcss)
  {
    id: "q-web-css-1",
    assessmentId: "seed-pool",
    competencyId: "comp-web-htmlcss",
    questionText: "Which CSS Flexbox property aligns items along the cross axis?",
    questionType: "mcq",
    options: ["justify-content", "align-items", "flex-direction", "flex-wrap"],
    correctAnswer: "align-items",
    explanation: "`justify-content` aligns flex items along the main axis, while `align-items` aligns flex items along the perpendicular cross axis.",
    difficulty: "beginner"
  },
  {
    id: "q-web-css-2",
    assessmentId: "seed-pool",
    competencyId: "comp-web-htmlcss",
    questionText: "In CSS Box Model, what is the correct order of components from outside to inside?",
    questionType: "mcq",
    options: [
      "Margin, Border, Padding, Content",
      "Border, Margin, Padding, Content",
      "Padding, Margin, Border, Content",
      "Content, Padding, Border, Margin"
    ],
    correctAnswer: "Margin, Border, Padding, Content",
    explanation: "From the outermost boundary inward: Margin (outer clear area), Border, Padding (space around content), and Content (text/image/elements).",
    difficulty: "beginner"
  },

  // WebDev - JS (comp-web-js)
  {
    id: "q-web-js-1",
    assessmentId: "seed-pool",
    competencyId: "comp-web-js",
    questionText: "What is the difference between `==` and `===` in JavaScript?",
    questionType: "mcq",
    options: [
      "There is no difference",
      "`==` checks value only with type coercion, while `===` checks both value and type strictly",
      "`===` converts types before comparing",
      "`==` is used for objects only"
    ],
    correctAnswer: "`==` checks value only with type coercion, while `===` checks both value and type strictly",
    explanation: "`==` performs abstract equality with implicit type conversion (e.g., `'5' == 5` is true), while strict equality `===` requires both operands to share the same type without coercion (`'5' === 5` is false).",
    difficulty: "beginner"
  },
  {
    id: "q-web-js-2",
    assessmentId: "seed-pool",
    competencyId: "comp-web-js",
    questionText: "What will `Promise.all([p1, p2])` do if `p1` rejects?",
    questionType: "mcq",
    options: [
      "Wait for p2 to complete before rejecting",
      "Reject immediately with p1's reason without waiting for p2 (fail-fast)",
      "Ignore p1 and resolve p2",
      "Return an array with null for p1"
    ],
    correctAnswer: "Reject immediately with p1's reason without waiting for p2 (fail-fast)",
    explanation: "`Promise.all()` is fail-fast: if any promise in the iterable rejects, the whole returned promise immediately rejects with that first rejection reason.",
    difficulty: "intermediate"
  },

  // WebDev - React (comp-web-react)
  {
    id: "q-web-react-1",
    assessmentId: "seed-pool",
    competencyId: "comp-web-react",
    questionText: "When does the cleanup function returned from `useEffect` run in React?",
    questionType: "mcq",
    options: [
      "Only when the entire browser window is refreshed",
      "Before the component unmounts and before re-running the effect on dependency change",
      "Immediately after every DOM repaint",
      "Only if an unhandled JavaScript error occurs"
    ],
    correctAnswer: "Before the component unmounts and before re-running the effect on dependency change",
    explanation: "React executes the cleanup function returned by `useEffect` before the component is removed from the UI (unmounted) and prior to re-running the effect whenever dependencies change.",
    difficulty: "intermediate"
  },

  // WebDev - Backend Express (comp-web-backend)
  {
    id: "q-web-be-1",
    assessmentId: "seed-pool",
    competencyId: "comp-web-backend",
    questionText: "In Express.js, what is the purpose of `express.json()` middleware?",
    questionType: "mcq",
    options: [
      "To automatically convert SQL queries to JSON",
      "To parse incoming HTTP request bodies with JSON payloads and populate `req.body`",
      "To encrypt responses with JSON Web Tokens",
      "To format server error logs in JSON"
    ],
    correctAnswer: "To parse incoming HTTP request bodies with JSON payloads and populate `req.body`",
    explanation: "`express.json()` is a built-in middleware based on body-parser that parses incoming requests with `Content-Type: application/json` and places the parsed object on `req.body`.",
    difficulty: "beginner"
  },

  // WebDev - DB & SQL (comp-web-db)
  {
    id: "q-web-db-1",
    assessmentId: "seed-pool",
    competencyId: "comp-web-db",
    questionText: "Which SQL clause is used to filter records based on an aggregate function (e.g., `COUNT(*) > 5`)?",
    questionType: "mcq",
    options: ["WHERE", "HAVING", "GROUP BY", "ORDER BY"],
    correctAnswer: "HAVING",
    explanation: "The `WHERE` clause filters rows before grouping/aggregation. The `HAVING` clause filters summarized groups after the `GROUP BY` aggregation has been applied.",
    difficulty: "intermediate"
  }
];

const DEFAULT_TEMPLATES: AssessmentTemplate[] = [
  {
    id: "template-py-midterm",
    domainId: "domain-python",
    title: "Python Core Competency & Logic Midterm",
    description: "Comprehensive timed evaluation assessing variables, functions, OOP patterns, and error handling with strict tab-locking.",
    timeLimitMinutes: 15,
    deadline: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    proctoringStrict: true,
    questions: DEFAULT_QUESTIONS.filter(q => q.competencyId.startsWith("comp-py")),
    createdBy: "Prof. Sarah Jenkins",
    createdAt: new Date().toISOString(),
    isPublished: true
  },
  {
    id: "template-web-fullstack",
    domainId: "domain-webdev",
    title: "Full-Stack Web Readiness Evaluation",
    description: "Standard industry readiness test covering React hooks, Flexbox, asynchronous JS, Express REST routes, and SQL.",
    timeLimitMinutes: 20,
    deadline: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    proctoringStrict: true,
    questions: DEFAULT_QUESTIONS.filter(q => q.competencyId.startsWith("comp-web")),
    createdBy: "Prof. Sarah Jenkins",
    createdAt: new Date().toISOString(),
    isPublished: true
  }
];

class Database {
  public data: DatabaseSchema = {
    users: [],
    domains: [],
    competencies: [],
    questions: [],
    assessmentTemplates: [],
    assessments: [],
    assessmentResults: [],
    skillGaps: [],
    learningResources: [],
    recommendations: [],
    materials: [],
    quizzes: [],
    quizAttempts: [],
    aiGenerationLogs: [],
    aiTutorConversations: [],
    featureFlags: DEFAULT_FEATURE_FLAGS,
    earnedBadges: [],
    masterySnapshots: [],
    studyTasks: [],
    studyGoals: [],
    studySessions: [],
    studyReminders: []
  };

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(DB_PATH)) {
        const fileContent = fs.readFileSync(DB_PATH, "utf-8").trim();
        if (fileContent.length > 5) {
          const parsed = JSON.parse(fileContent);
          this.data = {
            ...this.data,
            ...parsed
          };
        }
      }
    } catch (e) {
      console.error("Failed to load local DB, falling back to guaranteed defaults:", e);
    }

    // Ensure all seed data is fully populated and up to date
    this.ensureSeedData();
    this.save();
  }

  public save() {
    const tmpPath = `${DB_PATH}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    try {
      const payload = JSON.stringify(this.data, null, 2);
      fs.writeFileSync(tmpPath, payload, "utf-8");
      fs.renameSync(tmpPath, DB_PATH);
    } catch (e) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      console.error("Failed to write to DB path:", e);
    }
  }

  private ensureSeedData() {
    // 1. Users — NEVER seed hardcoded default accounts in production unless explicitly opted in
    if (isDemoSeedEnabled()) {
      if (!this.data.users || this.data.users.length === 0) {
        this.data.users = [...DEFAULT_USERS];
      } else {
        DEFAULT_USERS.forEach(defU => {
          const found = this.data.users.find(u => u.email.toLowerCase() === defU.email.toLowerCase());
          if (!found) {
            this.data.users.push(defU);
          } else {
            if (!found.role) found.role = defU.role;
            if (!found.passwordHash) found.passwordHash = defU.passwordHash;
          }
        });
      }
    } else if (!this.data.users) {
      this.data.users = [];
    }

    // 2. Domains
    if (!this.data.domains || this.data.domains.length === 0) {
      this.data.domains = [...DEFAULT_DOMAINS];
    } else {
      DEFAULT_DOMAINS.forEach(d => {
        if (!this.data.domains.some(existing => existing.id === d.id)) {
          this.data.domains.push(d);
        }
      });
    }

    // 3. Competencies
    if (!this.data.competencies || this.data.competencies.length === 0) {
      this.data.competencies = [...DEFAULT_COMPETENCIES];
    } else {
      DEFAULT_COMPETENCIES.forEach(c => {
        if (!this.data.competencies.some(existing => existing.id === c.id)) {
          this.data.competencies.push(c);
        }
      });
    }

    // 4. Learning Resources
    if (!this.data.learningResources || this.data.learningResources.length === 0) {
      this.data.learningResources = [...DEFAULT_RESOURCES];
    } else {
      DEFAULT_RESOURCES.forEach(r => {
        if (!this.data.learningResources.some(existing => existing.id === r.id)) {
          this.data.learningResources.push(r);
        }
      });
    }

    // 5. Questions
    if (!this.data.questions || this.data.questions.length === 0) {
      this.data.questions = [...DEFAULT_QUESTIONS];
    } else {
      DEFAULT_QUESTIONS.forEach(q => {
        if (!this.data.questions.some(existing => existing.id === q.id)) {
          this.data.questions.push(q);
        }
      });
    }

    // 6. Assessment Templates
    if (!this.data.assessmentTemplates || this.data.assessmentTemplates.length === 0) {
      this.data.assessmentTemplates = [...DEFAULT_TEMPLATES];
    }

    // 7. Feature Flags
    if (!this.data.featureFlags) {
      this.data.featureFlags = { ...DEFAULT_FEATURE_FLAGS };
    }

    // 8. Arrays safety
    if (!this.data.assessments) this.data.assessments = [];
    if (!this.data.assessmentResults) this.data.assessmentResults = [];
    if (!this.data.skillGaps) this.data.skillGaps = [];
    if (!this.data.recommendations) this.data.recommendations = [];
    if (!this.data.materials) this.data.materials = [];
    if (!this.data.quizzes) this.data.quizzes = [];
    if (!this.data.quizAttempts) this.data.quizAttempts = [];
    if (!this.data.aiGenerationLogs) this.data.aiGenerationLogs = [];
    if (!this.data.aiTutorConversations) this.data.aiTutorConversations = [];
    if (!this.data.studyTasks) this.data.studyTasks = [];
    if (!this.data.studyGoals) this.data.studyGoals = [];
    if (!this.data.studySessions) this.data.studySessions = [];
    if (!this.data.studyReminders) this.data.studyReminders = [];
  }

  // ==================== AUTH & USER MANAGEMENT ====================

  public getDemoUser(): User {
    const student = this.data.users.find(u => u.role === "student") || this.data.users[0];
    return student;
  }

  public getAllUsers(): User[] {
    return this.data.users.map(u => ({
      ...u,
      passwordHash: undefined // do not leak hashes in public list
    }));
  }

  public getUserById(id: string): User | undefined {
    return this.data.users.find(u => u.id === id);
  }

  public getUserByEmail(email: string): User | undefined {
    return this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  }

  private enrollStudentInGlobalCourses(student: User) {
    if (student.role !== "student") return;
    if (!student.enrolledCourseIds) student.enrolledCourseIds = [];
    for (const domain of this.data.domains) {
      if (domain.appliedToAll && !domain.studentId) {
        if (!student.enrolledCourseIds.includes(domain.id)) {
          student.enrolledCourseIds.push(domain.id);
        }
        if (!domain.assignedStudentIds) domain.assignedStudentIds = [];
        if (!domain.assignedStudentIds.includes(student.id)) {
          domain.assignedStudentIds.push(student.id);
          domain.enrolledStudentsCount = domain.assignedStudentIds.length;
        }
      }
    }
  }

  public registerUser(email: string, name: string, preferences: string, role: UserRole = "student"): User {
    const existing = this.getUserByEmail(email);
    if (existing) {
      existing.name = name;
      existing.learningPreferences = preferences;
      this.save();
      return existing;
    }
    const newUser: User = {
      id: makeSecureId("user"),
      email,
      name,
      role,
      learningPreferences: preferences,
      createdAt: new Date().toISOString()
    };
    this.enrollStudentInGlobalCourses(newUser);
    this.data.users.push(newUser);
    this.save();
    return newUser;
  }

  public registerWithPassword(email: string, name: string, password: string, preferences?: string, role: UserRole = "student"): User {
    const existing = this.getUserByEmail(email);
    if (existing) {
      throw new Error("Email is already registered in the platform");
    }
    if (!password || String(password).length < 8) {
      throw new Error("Password must be at least 8 characters long");
    }
    const passwordHash = hashPassword(password);
    const newUser: User = {
      id: makeSecureId("user"),
      email,
      name,
      role,
      learningPreferences: preferences || "I prefer interactive assessments.",
      passwordHash,
      createdAt: new Date().toISOString()
    };
    this.enrollStudentInGlobalCourses(newUser);
    this.data.users.push(newUser);
    this.save();
    return newUser;
  }

  public loginWithPassword(email: string, password: string): User | undefined {
    const user = this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!user || !user.passwordHash) return undefined;
    if (user.disabled) {
      throw new Error("This account has been disabled by the administrator.");
    }
    const check = verifyPassword(password, user.passwordHash);
    if (!check.valid) return undefined;
    if (check.needsRehash) {
      user.passwordHash = hashPassword(password);
      this.save();
    }
    return user;
  }

  public registerOrLoginGoogleUser(email: string, name: string): User {
    const existing = this.getUserByEmail(email);
    if (existing) {
      if (existing.disabled) {
        throw new Error("This account has been disabled by the administrator.");
      }
      return existing;
    }
    const newUser: User = {
      id: makeSecureId("user"),
      email,
      name,
      role: "student",
      learningPreferences: "I prefer interactive assessments.",
      createdAt: new Date().toISOString()
    };
    this.enrollStudentInGlobalCourses(newUser);
    this.data.users.push(newUser);
    this.save();
    return newUser;
  }

  public updateUserPreferences(userId: string, preferences: string): User | undefined {
    const user = this.getUserById(userId);
    if (user) {
      user.learningPreferences = preferences;
      this.save();
    }
    return user;
  }

  public updateUserProfile(
    userId: string,
    patch: {
      headline?: string;
      bio?: string;
      location?: string;
      githubUrl?: string;
      linkedinUrl?: string;
      department?: string;
      experienceYears?: number;
      qualifications?: string[];
      achievements?: string[];
      specializations?: string[];
    }
  ): User | undefined {
    const user = this.getUserById(userId);
    if (!user) return undefined;

    if ("headline" in patch) user.headline = patch.headline;
    if ("bio" in patch) user.bio = patch.bio;
    if ("location" in patch) user.location = patch.location;
    if ("githubUrl" in patch) user.githubUrl = patch.githubUrl;
    if ("linkedinUrl" in patch) user.linkedinUrl = patch.linkedinUrl;
    if ("department" in patch) user.department = patch.department;
    if ("experienceYears" in patch) user.experienceYears = patch.experienceYears;
    if ("qualifications" in patch) user.qualifications = patch.qualifications;
    if ("achievements" in patch) user.achievements = patch.achievements;
    if ("specializations" in patch) user.specializations = patch.specializations;

    this.save();
    return user;
  }

  /**
   * Synchronizes an authenticated Better Auth identity with db.json application data.
   * Uses the resolved appUserId (legacy_user_id if explicitly claimed, otherwise auth_user_id)
   * so unlinked OAuth registrations NEVER implicitly overwrite or claim existing legacy users by email.
   */
  public ensureSyncedAppUser(params: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    disabled?: boolean;
  }): User {
    let existing = this.getUserById(params.id);
    if (existing) {
      let changed = false;
      if (existing.role !== params.role) {
        existing.role = params.role;
        changed = true;
      }
      if (params.disabled !== undefined && Boolean(existing.disabled) !== params.disabled) {
        existing.disabled = params.disabled;
        changed = true;
      }
      if (params.name && existing.name !== params.name) {
        existing.name = params.name;
        changed = true;
      }
      if (changed) this.save();
      return existing;
    }

    const synced: User = {
      id: params.id,
      email: params.email,
      name: params.name,
      role: params.role || "student",
      learningPreferences: "I prefer step-by-step documentation and interactive diagnostics.",
      createdAt: new Date().toISOString(),
      disabled: Boolean(params.disabled),
    };
    this.enrollStudentInGlobalCourses(synced);
    this.data.users.push(synced);
    this.save();
    return synced;
  }

  /**
   * Verifies ownership proof of a legacy db.json account using its stored password hash
   * before linking it to an authenticated Better Auth identity.
   */
  public verifyLegacyAccountOwnership(email: string, password: string): User | null {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const user = this.data.users.find(
      (u) => u.email.toLowerCase() === cleanEmail && !u.id.startsWith("ba-")
    );
    if (!user || !user.passwordHash || !password) return null;

    const check = verifyPassword(password, user.passwordHash);
    if (!check.valid) return null;

    // Transparently upgrade legacy SHA-256 hash to salted scrypt on verified proof
    if (check.needsRehash) {
      user.passwordHash = hashPassword(password);
      this.save();
    }
    return user;
  }

  // Admin User CRUD Operations
  public adminCreateUser(params: { name: string; email: string; password?: string; role: UserRole; learningPreferences?: string }): User {
    const existing = this.getUserByEmail(params.email);
    if (existing) {
      throw new Error("A user with this email already exists");
    }
    if (!params.password || String(params.password).length < 8) {
      throw new Error("Password must be at least 8 characters long.");
    }
    const newUser: User = {
      id: makeSecureId("user"),
      email: params.email,
      name: params.name,
      role: params.role || "student",
      passwordHash: hashPassword(params.password),
      learningPreferences: params.learningPreferences || "Standard Curriculum",
      createdAt: new Date().toISOString(),
      disabled: false
    };
    this.enrollStudentInGlobalCourses(newUser);
    this.data.users.push(newUser);
    this.save();
    return newUser;
  }

  public adminUpdateUser(id: string, updates: Partial<User>): User {
    const user = this.getUserById(id);
    if (!user) throw new Error("User not found");

    if (updates.name !== undefined) user.name = String(updates.name).trim();
    if (updates.email !== undefined) user.email = String(updates.email).trim();
    if (updates.role !== undefined) user.role = updates.role;
    if (updates.disabled !== undefined) user.disabled = Boolean(updates.disabled);
    if (updates.featuresDisabled !== undefined && Array.isArray(updates.featuresDisabled)) {
      user.featuresDisabled = updates.featuresDisabled.map((f) => String(f));
    }
    if (updates.learningPreferences !== undefined) {
      user.learningPreferences = String(updates.learningPreferences);
    }

    this.save();
    return user;
  }

  public adminResetPassword(userId: string, newPassword: string): boolean {
    const user = this.getUserById(userId);
    if (!user) throw new Error("User not found");
    if (!newPassword || String(newPassword).length < 8) {
      throw new Error("Password must be at least 8 characters long");
    }
    user.passwordHash = hashPassword(newPassword);
    this.save();
    return true;
  }

  public adminDeleteUser(userId: string): boolean {
    const idx = this.data.users.findIndex(u => u.id === userId);
    if (idx === -1) return false;
    // Prevent deleting the root admin
    if (this.data.users[idx].email === "admin@skillgap.ai") {
      throw new Error("Cannot delete primary system administrator account");
    }
    this.data.users.splice(idx, 1);
    // Also clean up user's data
    this.data.assessments = this.data.assessments.filter(a => a.studentId !== userId);
    this.data.assessmentResults = this.data.assessmentResults.filter(ar => ar.studentId !== userId);
    this.data.skillGaps = this.data.skillGaps.filter(sg => sg.studentId !== userId);
    this.data.recommendations = this.data.recommendations.filter(r => r.studentId !== userId);
    this.save();
    return true;
  }

  // ==================== FEATURE FLAGS ====================

  public getFeatureFlags(): FeatureFlags {
    return this.data.featureFlags || DEFAULT_FEATURE_FLAGS;
  }

  public updateFeatureFlags(updates: Partial<FeatureFlags>): FeatureFlags {
    const current = this.data.featureFlags || DEFAULT_FEATURE_FLAGS;
    const allowedKeys: Array<keyof FeatureFlags> = [
      "enableAIAssessments",
      "enableAITutor",
      "enableAIQuizStudio",
      "enableStrictProctoring",
      "enableFreePracticeSources",
      "enableStudentRegistration",
      "enablePeerDiscussions",
    ];
    const next: FeatureFlags = { ...current };
    for (const key of allowedKeys) {
      if (updates && typeof updates[key] === "boolean") {
        next[key] = updates[key]!;
      }
    }
    this.data.featureFlags = next;
    this.save();
    return this.data.featureFlags;
  }

  // ==================== DOMAINS / COURSES ====================

  public getDomains(): LearningDomain[] {
    return this.data.domains;
  }

  public getDomainById(id: string): LearningDomain | undefined {
    return this.data.domains.find(d => d.id === id);
  }

  public addDomain(params: {
    name: string;
    description: string;
    deadline?: string;
    instructor?: string;
    instructorId?: string;
    studentId?: string;
    topics?: string[];
    syllabusModules?: CourseSyllabusModule[];
    applyToAll?: boolean;
    aiGenerated?: boolean;
    learningResources?: Array<{
      title: string;
      url: string;
      description: string;
      source?: string;
      resourceType?: LearningResource["resourceType"];
      topicName?: string;
    }>;
  }): LearningDomain {
    const id = makeSecureId("domain");
    const baseName = params.name.trim();
    const isAppliedToAll = !params.studentId && Boolean(params.applyToAll);

    const students = this.data.users.filter(u => u.role === "student");
    const assignedIds = params.studentId
      ? [params.studentId]
      : isAppliedToAll
      ? students.map(s => s.id)
      : [];

    const rawModules = Array.isArray(params.syllabusModules) ? params.syllabusModules : [];
    const normalizedTopics: string[] = rawModules.length > 0
      ? rawModules.map(m => String(m.topicName || "").trim()).filter(Boolean)
      : Array.isArray(params.topics)
      ? params.topics.map(t => String(t || "").trim()).filter(Boolean)
      : [];

    const storedModules: CourseSyllabusModule[] | undefined = rawModules.length > 0
      ? rawModules.map(m => ({
          topicName: String(m.topicName || "").trim(),
          summary: String(m.summary || "").trim(),
          learningObjectives: Array.isArray(m.learningObjectives) ? m.learningObjectives : []
        }))
      : normalizedTopics.length > 0
      ? normalizedTopics.map(topicName => ({
          topicName,
          summary: `Core concepts, practical workflows, and assessment standards for ${topicName} in ${baseName}.`,
          learningObjectives: [`Understand foundational principles of ${topicName}`]
        }))
      : undefined;

    const newDomain: LearningDomain = {
      id,
      name: baseName,
      description: params.description,
      createdAt: new Date().toISOString(),
      deadline: params.deadline || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      instructor: params.instructor || "Curriculum Faculty",
      instructorId: params.instructorId,
      status: "active",
      enrolledStudentsCount: assignedIds.length,
      assignedStudentIds: assignedIds,
      studentId: params.studentId,
      topics: normalizedTopics.length > 0 ? normalizedTopics : undefined,
      syllabusModules: storedModules,
      appliedToAll: isAppliedToAll,
      aiGenerated: Boolean(params.aiGenerated)
    };
    this.data.domains.push(newDomain);

    const createdComps: Competency[] = [];

    if (rawModules.length > 0) {
      rawModules.forEach((mod, idx) => {
        const compId = `comp-${id}-${idx + 1}`;
        const topicTitle = String(mod.topicName || `Topic ${idx + 1}`).trim();
        const topicSummary = String(mod.summary || `Master key concepts and hands-on skills in ${topicTitle}.`).trim();

        const comp: Competency = {
          id: compId,
          domainId: id,
          name: topicTitle,
          description: topicSummary
        };
        this.data.competencies.push(comp);
        createdComps.push(comp);

        const modQuestions = Array.isArray(mod.questions) && mod.questions.length > 0
          ? mod.questions
          : [
              {
                questionText: `Which foundational practice best aligns with ${topicTitle} in ${baseName}?`,
                questionType: "mcq" as const,
                options: [
                  `Apply standardized architectural principles and least-privilege validation for ${topicTitle}`,
                  `Bypass access boundaries and disable configuration verification`,
                  `Store all runtime credentials in plaintext source code`,
                  `Avoid monitoring and fault isolation across components`
                ],
                correctAnswer: `Apply standardized architectural principles and least-privilege validation for ${topicTitle}`,
                explanation: `${topicTitle} relies on structured design, least-privilege controls, and consistent validation.`,
                difficulty: "intermediate" as const
              }
            ];

        modQuestions.forEach((q, qIdx) => {
          const isFillBlank = q.questionType === "fill_blank";
          const opts = isFillBlank
            ? []
            : Array.isArray(q.options) && q.options.length > 0
            ? q.options
            : ["Option A", "Option B", "Option C", "Option D"];
          const resolvedCorrect = isFillBlank
            ? String(q.correctAnswer || "").trim()
            : resolveCorrectAnswerText({ options: opts, correctAnswer: q.correctAnswer }) || opts[0];
          const diff = q.difficulty === "beginner" || q.difficulty === "advanced" ? q.difficulty : "intermediate";

          this.data.questions.push({
            id: `q-${id}-${idx + 1}-${qIdx + 1}`,
            assessmentId: "",
            competencyId: compId,
            questionText: q.questionText,
            questionType: isFillBlank ? "fill_blank" : "mcq",
            options: opts,
            correctAnswer: resolvedCorrect,
            acceptedAnswers: isFillBlank ? q.acceptedAnswers : undefined,
            explanation: q.explanation || `Covers ${topicTitle} in ${baseName}.`,
            difficulty: diff
          });
        });
      });
    } else if (normalizedTopics.length > 0) {
      normalizedTopics.forEach((topicTitle, idx) => {
        const compId = `comp-${id}-${idx + 1}`;
        const comp: Competency = {
          id: compId,
          domainId: id,
          name: topicTitle,
          description: `Core concepts, applied patterns, and assessment benchmarks for ${topicTitle} in ${baseName}.`
        };
        this.data.competencies.push(comp);
        createdComps.push(comp);

        this.data.questions.push({
          id: `q-${id}-${idx + 1}-1`,
          assessmentId: "",
          competencyId: compId,
          questionText: `What is a primary engineering best practice when applying ${topicTitle} in ${baseName}?`,
          questionType: "mcq",
          options: [
            `Design modular workflows with clear boundaries, least-privilege controls, and verification`,
            `Bypass validation checks and store configuration secrets in source files`,
            `Combine unrelated services into a single unmonitored global routine`,
            `Disable structured logging and error boundaries in production`
          ],
          correctAnswer: `Design modular workflows with clear boundaries, least-privilege controls, and verification`,
          explanation: `Structured boundaries, security hygiene, and verification are core tenets of ${topicTitle}.`,
          difficulty: "intermediate"
        });
      });
    } else {
      // Auto-create standard competencies for this course
      const comp1: Competency = {
        id: `comp-${id}-1`,
        domainId: id,
        name: `${baseName} Core Fundamentals`,
        description: `Core concepts, primary syntax, and architectural structure in ${baseName}.`
      };
      const comp2: Competency = {
        id: `comp-${id}-2`,
        domainId: id,
        name: `${baseName} Practical Applications`,
        description: `Hands-on development, implementation patterns, and workflows in ${baseName}.`
      };
      const comp3: Competency = {
        id: `comp-${id}-3`,
        domainId: id,
        name: `${baseName} Debugging & Best Practices`,
        description: `Error handling, performance optimization, and industry standards in ${baseName}.`
      };
      this.data.competencies.push(comp1, comp2, comp3);
      createdComps.push(comp1, comp2, comp3);

      // Auto-create rich starter diagnostic questions for the course pool
      const q1: Question = {
        id: `q-${id}-1`,
        assessmentId: "",
        competencyId: comp1.id,
        questionText: `In ${baseName}, what is the recommended approach for initializing core structures and handling primary inputs?`,
        questionType: "mcq",
        options: [
          `Follow standardized type definitions and validate arguments before execution`,
          `Rely exclusively on global mutable variables across scopes`,
          `Disable runtime safety checks and suppression handlers`,
          `Hardcode environment configurations directly into module declarations`
        ],
        correctAnswer: `Follow standardized type definitions and validate arguments before execution`,
        explanation: `Validating inputs and adhering to standard type patterns ensures robustness and prevents unexpected runtime failures in ${baseName}.`,
        difficulty: "beginner"
      };

      const q2: Question = {
        id: `q-${id}-2`,
        assessmentId: "",
        competencyId: comp1.id,
        questionText: `Which of the following best characterizes scope and lifecycle management in ${baseName}?`,
        questionType: "mcq",
        options: [
          `Variables should be scoped as narrowly as practical to avoid unintentional side effects`,
          `All identifiers must reside in the global root namespace`,
          `Memory is never released until the host process completely shuts down`,
          `Lexical scoping is prohibited in modern system standards`
        ],
        correctAnswer: `Variables should be scoped as narrowly as practical to avoid unintentional side effects`,
        explanation: `Restricting scope to the minimum necessary block prevents namespace collisions and promotes modular code.`,
        difficulty: "beginner"
      };

      const q3: Question = {
        id: `q-${id}-3`,
        assessmentId: "",
        competencyId: comp2.id,
        questionText: `When implementing a production feature in ${baseName}, what is the best strategy for handling asynchronous operations or external I/O?`,
        questionType: "mcq",
        options: [
          `Utilize structured asynchronous handling with centralized catch/fallback handlers`,
          `Block the main application thread synchronously until the remote host responds`,
          `Ignore rejected promises or network connection timeouts entirely`,
          `Execute network requests inside an infinite synchronous polling loop`
        ],
        correctAnswer: `Utilize structured asynchronous handling with centralized catch/fallback handlers`,
        explanation: `Non-blocking asynchronous operations paired with robust error handling maintain responsiveness and fault tolerance.`,
        difficulty: "intermediate"
      };

      const q4: Question = {
        id: `q-${id}-4`,
        assessmentId: "",
        competencyId: comp2.id,
        questionText: `How does modularization benefit software architecture in ${baseName}?`,
        questionType: "mcq",
        options: [
          `It encapsulates specific responsibilities, simplifies testing, and encourages reuse`,
          `It drastically increases compilation overhead with zero organizational benefits`,
          `It forces all application logic into a single monolithic script`,
          `It prevents code maintainers from utilizing third-party libraries`
        ],
        correctAnswer: `It encapsulates specific responsibilities, simplifies testing, and encourages reuse`,
        explanation: `Modular decomposition allows teams to isolate concerns and unit test components independently.`,
        difficulty: "intermediate"
      };

      const q5: Question = {
        id: `q-${id}-5`,
        assessmentId: "",
        competencyId: comp3.id,
        questionText: `What is the primary objective of automated unit and integration tests in a ${baseName} workflow?`,
        questionType: "mcq",
        options: [
          `To rapidly detect regressions, verify expected behavior, and ensure release quality`,
          `To replace static documentation and remove the need for version control`,
          `To intentionally increase build execution latency for compliance audits`,
          `To obfuscate binary packages before publishing to package registries`
        ],
        correctAnswer: `To rapidly detect regressions, verify expected behavior, and ensure release quality`,
        explanation: `Automated testing gives engineers confidence that changes do not break existing functionality.`,
        difficulty: "advanced"
      };

      this.data.questions.push(q1, q2, q3, q4, q5);
    }

    // Store real internet-discovered learning resources if supplied
    if (Array.isArray(params.learningResources) && params.learningResources.length > 0) {
      this.saveDomainResources(id, params.learningResources);
    }

    // Enroll target students
    if (params.studentId) {
      const student = this.getUserById(params.studentId);
      if (student) {
        if (!student.enrolledCourseIds) student.enrolledCourseIds = [];
        if (!student.enrolledCourseIds.includes(id)) {
          student.enrolledCourseIds.push(id);
        }
      }
    } else if (isAppliedToAll) {
      students.forEach(student => {
        if (!student.enrolledCourseIds) student.enrolledCourseIds = [];
        if (!student.enrolledCourseIds.includes(id)) {
          student.enrolledCourseIds.push(id);
        }
      });
    }

    this.save();
    return newDomain;
  }

  public updateDomain(id: string, updates: Partial<LearningDomain>): LearningDomain {
    const domain = this.getDomainById(id);
    if (!domain) throw new Error("Course not found");
    if (updates.name !== undefined && String(updates.name).trim()) {
      domain.name = String(updates.name).trim().slice(0, 180);
    }
    if (updates.description !== undefined) {
      domain.description = String(updates.description).trim().slice(0, 2000);
    }
    if (updates.deadline !== undefined) {
      domain.deadline = String(updates.deadline).trim();
    }
    if (updates.instructor !== undefined) {
      domain.instructor = String(updates.instructor).trim().slice(0, 120);
    }
    if (updates.status === "active" || updates.status === "archived") {
      domain.status = updates.status;
    }
    if (Array.isArray(updates.topics)) {
      domain.topics = updates.topics.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 40);
    }
    if (typeof updates.appliedToAll === "boolean" && !domain.studentId) {
      domain.appliedToAll = updates.appliedToAll;
    }
    this.save();
    return domain;
  }

  public assignStudentsToCourse(courseId: string, studentIds: string[]): LearningDomain {
    const domain = this.getDomainById(courseId);
    if (!domain) throw new Error("Course not found");
    domain.assignedStudentIds = studentIds;
    domain.enrolledStudentsCount = studentIds.length;
    
    // Also sync to users
    this.data.users.forEach(u => {
      if (u.role === "student") {
        if (!u.enrolledCourseIds) u.enrolledCourseIds = [];
        if (studentIds.includes(u.id)) {
          if (!u.enrolledCourseIds.includes(courseId)) {
            u.enrolledCourseIds.push(courseId);
          }
        } else {
          u.enrolledCourseIds = u.enrolledCourseIds.filter(cid => cid !== courseId);
        }
      }
    });

    this.save();
    return domain;
  }

  public assignStudentsToExam(templateId: string, studentIds: string[]): AssessmentTemplate {
    const template = this.getAssessmentTemplate(templateId);
    if (!template) throw new Error("Exam template not found");
    template.assignedStudentIds = studentIds;
    this.save();
    return template;
  }

  public deleteDomain(id: string): boolean {
    const idx = this.data.domains.findIndex(d => d.id === id);
    if (idx === -1) return false;
    this.data.domains.splice(idx, 1);
    this.save();
    return true;
  }

  // ==================== COMPETENCIES ====================

  public getCompetenciesByDomain(domainId: string): Competency[] {
    return this.data.competencies.filter(c => c.domainId === domainId);
  }

  public getCompetency(id: string): Competency | undefined {
    return this.data.competencies.find(c => c.id === id);
  }

  public addCompetency(params: { domainId: string; name: string; description: string }): Competency {
    const id = makeSecureId("comp");
    const newComp: Competency = {
      id,
      domainId: params.domainId,
      name: String(params.name || "").trim().slice(0, 160),
      description: String(params.description || "").trim().slice(0, 1000)
    };
    this.data.competencies.push(newComp);
    this.save();
    return newComp;
  }

  // ==================== QUESTIONS POOL ====================

  public getQuestionsForDomain(domainId: string): Question[] {
    const comps = this.getCompetenciesByDomain(domainId);
    const compIds = comps.map(c => c.id);
    return this.data.questions.filter(q => compIds.includes(q.competencyId));
  }

  public addQuestionToPool(q: Omit<Question, "id">): Question {
    const newQuestion: Question = {
      ...q,
      id: makeSecureId("q")
    };
    this.data.questions.push(newQuestion);
    this.save();
    return newQuestion;
  }

  // ==================== LEARNING RESOURCES ====================

  public getResourcesByDomain(domainId: string): LearningResource[] {
    return (this.data.learningResources || []).filter(r => r.domainId === domainId);
  }

  public saveDomainResources(
    domainId: string,
    resources: Array<{
      title: string;
      url: string;
      description: string;
      source?: string;
      resourceType?: LearningResource["resourceType"];
      topicName?: string;
    }>,
    replaceExisting = false
  ): LearningResource[] {
    const comps = this.getCompetenciesByDomain(domainId);
    const defaultCompId = comps[0]?.id || "comp-core";

    if (replaceExisting) {
      this.data.learningResources = this.data.learningResources.filter(r => r.domainId !== domainId);
    } else {
      // Remove any legacy synthetic wikipedia/github topic links when replacing with live web resources
      this.data.learningResources = this.data.learningResources.filter(
        r =>
          r.domainId !== domainId ||
          (!r.url.includes("en.wikipedia.org/wiki/") && !r.url.includes("github.com/topics/"))
      );
    }

    const existingUrls = new Set(
      this.data.learningResources.filter(r => r.domainId === domainId).map(r => r.url.trim())
    );

    const added: LearningResource[] = [];

    resources.forEach((res, idx) => {
      const cleanUrl = String(res.url || "").trim();
      if (!cleanUrl || existingUrls.has(cleanUrl)) return;
      existingUrls.add(cleanUrl);

      const topicLower = String(res.topicName || "").toLowerCase();
      const matchedComp =
        comps.find(c => c.name.toLowerCase() === topicLower) ||
        comps.find(
          c =>
            topicLower &&
            (c.name.toLowerCase().includes(topicLower) || topicLower.includes(c.name.toLowerCase()))
        ) ||
        comps[idx % Math.max(comps.length, 1)];

      const record: LearningResource = {
        id: `res-${domainId}-${Math.random().toString(36).substr(2, 7)}-${idx + 1}`,
        domainId,
        competencyId: matchedComp?.id || defaultCompId,
        title: String(res.title || "Free Online Learning Resource").trim(),
        description: String(res.description || "").trim(),
        resourceType: res.resourceType || "article",
        source: String(res.source || "Web Resource").trim(),
        url: cleanUrl,
        createdAt: new Date().toISOString()
      };

      this.data.learningResources.push(record);
      added.push(record);
    });

    this.save();
    return this.getResourcesByDomain(domainId);
  }

  // ==================== QUESTION ASSEMBLY (30 / 50 + FILL IN THE BLANK) ====================

  public buildDomainQuestionSet(
    domainId: string,
    targetCount = 30,
    seedQuestions?: Question[]
  ): Question[] {
    const safeTarget = Math.min(Math.max(Number(targetCount) || 30, 5), 50);
    const domain = this.getDomainById(domainId);
    const domainName = domain?.name || "Curriculum Track";
    const comps = this.getCompetenciesByDomain(domainId);
    const effectiveComps =
      comps.length > 0
        ? comps
        : [{ id: "comp-core", domainId, name: domainName, description: domain?.description || "" }];

    const result: Question[] = [];
    const seenTexts = new Set<string>();

    const pushUnique = (q: Question) => {
      const key = String(q.questionText || "").trim().toLowerCase();
      if (!key || seenTexts.has(key)) return;
      seenTexts.add(key);
      result.push({
        ...q,
        questionType: q.questionType === "fill_blank" ? "fill_blank" : "mcq",
        options: q.questionType === "fill_blank" ? [] : Array.isArray(q.options) ? q.options : [],
        correctAnswer:
          q.questionType === "fill_blank"
            ? String(q.correctAnswer || "").trim()
            : resolveCorrectAnswerText(q) || q.correctAnswer || ""
      });
    };

    // 1. Add custom/AI-generated seed questions first if provided
    if (Array.isArray(seedQuestions)) {
      seedQuestions.forEach(pushUnique);
    }

    // 2. Pull remaining questions from domain pool
    if (result.length < safeTarget) {
      const pool = [...this.getQuestionsForDomain(domainId)].sort(() => 0.5 - Math.random());
      for (const q of pool) {
        if (result.length >= safeTarget) break;
        pushUnique(q);
      }
    }

    // 3. Ensure at least ~20% fill-in-the-blank questions + pad to exact targetCount
    const desiredFillBlankCount = Math.max(2, Math.round(safeTarget * 0.2));
    let currentFillBlankCount = result.filter(q => q.questionType === "fill_blank").length;

    const fillBlankBank = [
      {
        makeText: (comp: string) =>
          `In ${comp} (${domainName}), granting users or services only the minimum permissions required is the principle of _____ privilege.`,
        correctAnswer: "least",
        acceptedAnswers: ["least", "least privilege"],
        explanation: (comp: string) => `The principle of least privilege limits access rights in ${comp} to reduce risk exposure.`,
        difficulty: "beginner" as const
      },
      {
        makeText: (comp: string) =>
          `Before processing user-supplied data in ${comp}, applications should enforce input _____ to prevent malformed payloads.`,
        correctAnswer: "validation",
        acceptedAnswers: ["validation", "sanitization", "verification"],
        explanation: (comp: string) => `Input validation verifies format, type, and bounds before execution in ${comp}.`,
        difficulty: "beginner" as const
      },
      {
        makeText: (comp: string) =>
          `Splitting ${comp} into small, independent, reusable components with clear interfaces is called _____.`,
        correctAnswer: "modularization",
        acceptedAnswers: ["modularization", "modularity", "decomposition"],
        explanation: (_comp: string) => `Modularization improves testability, isolation, and maintainability across ${domainName}.`,
        difficulty: "beginner" as const
      },
      {
        makeText: (comp: string) =>
          `To verify individual functions or components in ${comp} automatically after changes, engineers write _____ tests.`,
        correctAnswer: "unit",
        acceptedAnswers: ["unit", "automated", "regression"],
        explanation: (comp: string) => `Unit tests check discrete units of ${comp} logic rapidly and catch regressions early.`,
        difficulty: "intermediate" as const
      },
      {
        makeText: (comp: string) =>
          `Verifying who a user or service is before evaluating access permissions separates authentication from _____.`,
        correctAnswer: "authorization",
        acceptedAnswers: ["authorization", "access control"],
        explanation: (comp: string) => `Authentication confirms identity, whereas authorization checks what actions ${comp} permits.`,
        difficulty: "intermediate" as const
      },
      {
        makeText: (comp: string) =>
          `Storing configuration secrets in environment variables instead of source code prevents accidental credential _____.`,
        correctAnswer: "exposure",
        acceptedAnswers: ["exposure", "leakage", "leaks"],
        explanation: (comp: string) => `Keeping secrets out of version control protects ${comp} environments from compromise.`,
        difficulty: "intermediate" as const
      },
      {
        makeText: (comp: string) =>
          `In high-traffic ${comp} workflows, caching frequently accessed data in memory helps reduce response _____.`,
        correctAnswer: "latency",
        acceptedAnswers: ["latency", "delay"],
        explanation: (_comp: string) => `Caching cuts redundant roundtrips and lowers latency for ${domainName} workloads.`,
        difficulty: "intermediate" as const
      },
      {
        makeText: (comp: string) =>
          `Pinning dependency versions with a lockfile guarantees reproducible _____ across development and production environments.`,
        correctAnswer: "builds",
        acceptedAnswers: ["builds", "deployments", "environments"],
        explanation: (comp: string) => `Deterministic lockfiles prevent dependency drift in ${comp}.`,
        difficulty: "intermediate" as const
      },
      {
        makeText: (comp: string) =>
          `Distributing incoming requests across multiple healthy backend instances in ${comp} is known as load _____.`,
        correctAnswer: "balancing",
        acceptedAnswers: ["balancing", "load balancing"],
        explanation: (_comp: string) => `Load balancing removes single points of failure and scales ${domainName} capacity.`,
        difficulty: "advanced" as const
      },
      {
        makeText: (comp: string) =>
          `Capturing structured events, metrics, and error traces in production ${comp} systems provides operational _____.`,
        correctAnswer: "observability",
        acceptedAnswers: ["observability", "monitoring", "logging"],
        explanation: (comp: string) => `Observability makes internal ${comp} runtime behavior inspectable during incidents.`,
        difficulty: "advanced" as const
      },
      {
        makeText: (comp: string) =>
          `Handling external I/O without blocking the main execution thread relies on _____ execution.`,
        correctAnswer: "asynchronous",
        acceptedAnswers: ["asynchronous", "async", "non-blocking"],
        explanation: (comp: string) => `Asynchronous I/O keeps ${comp} responsive while waiting on network or storage operations.`,
        difficulty: "advanced" as const
      },
      {
        makeText: (comp: string) =>
          `Designing retry logic so repeated identical requests produce the same state in ${comp} ensures _____.`,
        correctAnswer: "idempotency",
        acceptedAnswers: ["idempotency", "idempotence"],
        explanation: (_comp: string) => `Idempotent operations allow safe retries across distributed ${domainName} workflows.`,
        difficulty: "advanced" as const
      }
    ];

    const mcqScenarios = [
      {
        topicTag: "Error Handling",
        prompt: (comp: string) =>
          `When an unexpected runtime failure occurs in ${comp} within ${domainName}, which handling strategy is most resilient?`,
        correct: `Log structured diagnostic context, contain the failure boundary, and return a clear fallback response`,
        distractors: [
          `Suppress the exception silently and continue mutating shared state`,
          `Expose raw stack traces and internal database credentials to end users`,
          `Terminate the entire host process without recording diagnostics`
        ],
        explanation: (comp: string) => `Structured error boundaries preserve system stability and speed up root-cause debugging in ${comp}.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Access Security",
        prompt: (comp: string) =>
          `Which access control practice best protects sensitive ${comp} resources in ${domainName}?`,
        correct: `Enforce role-based permissions, short-lived tokens, and server-side policy verification`,
        distractors: [
          `Rely solely on client-side UI hiding without backend authorization checks`,
          `Share a single root administrator credential across all developers and services`,
          `Disable transport encryption on internal service endpoints`
        ],
        explanation: (_comp: string) => `Server-side authorization and scoped credentials enforce security guarantees consistently.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Testing Strategy",
        prompt: (comp: string) =>
          `How should automated tests be structured when validating new changes in ${comp}?`,
        correct: `Combine isolated unit checks for core logic with integration tests verifying real boundary contracts`,
        distractors: [
          `Skip automated tests completely and verify only through ad-hoc manual clicks in production`,
          `Mock out the unit under test itself so every assertion passes unconditionally`,
          `Run tests once at project creation and disable them prior to releases`
        ],
        explanation: (comp: string) => `Layered unit and integration testing validates both internal correctness and component interactions in ${comp}.`,
        difficulty: "beginner" as const
      },
      {
        topicTag: "Scalability",
        prompt: (comp: string) =>
          `What design choice best prevents bottlenecks as ${comp} workloads grow in ${domainName}?`,
        correct: `Keep compute components stateless, index critical queries, and offload heavy tasks asynchronously`,
        distractors: [
          `Store all user session state strictly in a single local process memory array`,
          `Execute full-table scans on every incoming request loop`,
          `Synchronous sleep-wait inside critical request handlers`
        ],
        explanation: (comp: string) => `Stateless workers and asynchronous processing allow ${comp} to scale horizontally under load.`,
        difficulty: "advanced" as const
      },
      {
        topicTag: "Maintainability",
        prompt: (comp: string) =>
          `Which code organization rule improves long-term maintainability across ${comp} modules?`,
        correct: `Define clear single-responsibility interfaces with explicit types and minimal coupling`,
        distractors: [
          `Merge unrelated configuration, UI markup, and storage logic into a single monolithic file`,
          `Use cryptic single-letter identifiers and implicit global side effects`,
          `Duplicate validation logic across every endpoint rather than reusing a shared helper`
        ],
        explanation: (comp: string) => `Clear boundaries and shared contracts reduce regression risk when evolving ${comp}.`,
        difficulty: "beginner" as const
      },
      {
        topicTag: "Observability",
        prompt: (comp: string) =>
          `Which telemetry signal is most helpful for pinpointing latency regressions in ${comp}?`,
        correct: `Structured request timing metrics paired with correlation IDs across service boundaries`,
        distractors: [
          `Unstructured console print statements without timestamps or request identifiers`,
          `Deleting historical logs daily before inspecting error rates`,
          `Measuring only disk free space once per month`
        ],
        explanation: (comp: string) => `Correlated timing metrics trace bottlenecks directly to the slow operation inside ${comp}.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Configuration",
        prompt: (comp: string) =>
          `How should environment-specific settings (API endpoints, secrets, timeouts) be managed in ${comp}?`,
        correct: `Inject validated configuration via environment variables or dedicated secret managers per environment`,
        distractors: [
          `Commit production API keys directly into public repository source files`,
          `Hardcode localhost URLs throughout core application modules`,
          `Prompt end users to type server secrets manually in the browser UI`
        ],
        explanation: (_comp: string) => `Externalized configuration cleanly separates code from environment deployment details.`,
        difficulty: "beginner" as const
      },
      {
        topicTag: "Data Integrity",
        prompt: (comp: string) =>
          `When updating related records in ${comp}, how do you prevent partial or inconsistent state on failure?`,
        correct: `Wrap interdependent writes inside atomic transactions with rollback on error`,
        distractors: [
          `Perform uncoordinated sequential writes and ignore intermediate network errors`,
          `Overwrite records without concurrency or schema validation checks`,
          `Defer all persistence strictly to browser volatile memory`
        ],
        explanation: (_comp: string) => `Atomic transactions guarantee either all dependent updates succeed together or none persist.`,
        difficulty: "advanced" as const
      },
      {
        topicTag: "API Contracts",
        prompt: (comp: string) =>
          `What is the primary purpose of schema validation at ${comp} service boundaries?`,
        correct: `Reject malformed inputs early with predictable error codes before corrupting downstream logic`,
        distractors: [
          `Silently coerce invalid payloads into random default values`,
          `Increase payload size artificially for network inspection`,
          `Bypass authentication middleware for malformed JSON requests`
        ],
        explanation: (_comp: string) => `Early schema validation protects business logic and gives callers actionable error messages.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Fault Tolerance",
        prompt: (comp: string) =>
          `When calling an external dependency from ${comp}, why should requests define explicit timeouts and backoff retries?`,
        correct: `To prevent hung upstream connections from exhausting worker resources and cascading failures`,
        distractors: [
          `To force connections to stay open indefinitely until server memory fills`,
          `To retry failed requests in a tight zero-delay infinite loop`,
          `To disable TLS certificate checks on slow networks`
        ],
        explanation: (_comp: string) => `Bounded timeouts and exponential backoff protect ${domainName} services from cascading outages.`,
        difficulty: "advanced" as const
      },
      {
        topicTag: "Deployment",
        prompt: (comp: string) =>
          `What advantage does CI/CD automation provide when shipping ${comp} updates in ${domainName}?`,
        correct: `Runs linting, type checks, tests, and reproducible builds consistently before deployment`,
        distractors: [
          `Allows unreviewed edits directly on live production servers`,
          `Eliminates version control history to save storage`,
          `Disables rollback capabilities once deployed`
        ],
        explanation: (_comp: string) => `Automated pipelines catch issues before release and standardize deployments.`,
        difficulty: "beginner" as const
      },
      {
        topicTag: "Performance",
        prompt: (comp: string) =>
          `Which optimization approach should be taken first when improving performance in ${comp}?`,
        correct: `Profile real bottlenecks first, eliminate redundant work/N+1 queries, then verify improvements`,
        distractors: [
          `Rewrite stable readable code in assembly before measuring runtime behavior`,
          `Disable all safety validations and logging to shave microseconds blindly`,
          `Cache mutable user-specific authorization failures globally across all users`
        ],
        explanation: (comp: string) => `Profiling before optimizing focuses engineering effort on measurable bottlenecks in ${comp}.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Architecture",
        prompt: (comp: string) =>
          `In ${comp}, why is decoupling business rules from presentation or transport layers recommended?`,
        correct: `Core domain logic remains testable and reusable regardless of UI or API delivery changes`,
        distractors: [
          `It forces database SQL queries to run directly inside frontend button handlers`,
          `It prevents sharing types between validation and persistence layers`,
          `It requires duplicating business logic across every client view`
        ],
        explanation: (_comp: string) => `Decoupling domain rules keeps ${domainName} architectures clean and adaptable.`,
        difficulty: "intermediate" as const
      },
      {
        topicTag: "Lifecycle",
        prompt: (comp: string) =>
          `How should deprecated interfaces or features be retired safely in ${comp}?`,
        correct: `Version endpoints, communicate deprecation notices with migration paths, and monitor remaining usage`,
        distractors: [
          `Delete active endpoints immediately with zero notice to consumers`,
          `Leave conflicting undocumented behaviors active forever under the same route`,
          `Return HTTP 200 OK with empty payloads for removed operations`
        ],
        explanation: (comp: string) => `Graceful deprecation protects active integrations during ${comp} upgrades.`,
        difficulty: "advanced" as const
      }
    ];

    // Add missing fill-in-the-blank items first so every 30/50 assessment has mixed question types
    let bankIdx = 0;
    while (currentFillBlankCount < desiredFillBlankCount && result.length < safeTarget && bankIdx < fillBlankBank.length * 4) {
      const template = fillBlankBank[bankIdx % fillBlankBank.length];
      const comp = effectiveComps[bankIdx % effectiveComps.length];
      const questionText = template.makeText(comp.name);
      const beforeLen = result.length;

      pushUnique({
        id: `q-fb-${domainId}-${bankIdx + 1}-${Math.random().toString(36).substr(2, 5)}`,
        assessmentId: "",
        competencyId: comp.id,
        questionText,
        questionType: "fill_blank",
        options: [],
        correctAnswer: template.correctAnswer,
        acceptedAnswers: template.acceptedAnswers,
        explanation: template.explanation(comp.name),
        difficulty: template.difficulty
      });

      if (result.length > beforeLen) {
        currentFillBlankCount++;
      }
      bankIdx++;
    }

    // Pad remaining slots up to safeTarget with competency-tailored MCQs
    let mcqIdx = 0;
    while (result.length < safeTarget && mcqIdx < mcqScenarios.length * Math.max(effectiveComps.length, 2) + 30) {
      const scenario = mcqScenarios[mcqIdx % mcqScenarios.length];
      const comp = effectiveComps[Math.floor(mcqIdx / mcqScenarios.length) % effectiveComps.length];
      const variantRound = Math.floor(mcqIdx / (mcqScenarios.length * effectiveComps.length));
      const suffix = variantRound > 0 ? ` (Scenario ${variantRound + 1})` : "";
      const options = [scenario.correct, ...scenario.distractors];
      // Deterministic rotation so correct answer isn't always first option
      const shift = (mcqIdx + effectiveComps.length) % options.length;
      const rotatedOptions = [...options.slice(shift), ...options.slice(0, shift)];

      pushUnique({
        id: `q-mcq-${domainId}-${mcqIdx + 1}-${Math.random().toString(36).substr(2, 5)}`,
        assessmentId: "",
        competencyId: comp.id,
        questionText: `${scenario.prompt(comp.name)}${suffix}`,
        questionType: "mcq",
        options: rotatedOptions,
        correctAnswer: scenario.correct,
        explanation: scenario.explanation(comp.name),
        difficulty: scenario.difficulty
      });
      mcqIdx++;
    }

    return result.slice(0, safeTarget);
  }

  // ==================== ASSESSMENT TEMPLATES (TEACHER/ADMIN) ====================

  public getAssessmentTemplates(): AssessmentTemplate[] {
    return this.data.assessmentTemplates;
  }

  public getAssessmentTemplate(id: string): AssessmentTemplate | undefined {
    return this.data.assessmentTemplates.find(t => t.id === id);
  }

  public createAssessmentTemplate(params: {
    domainId: string;
    title: string;
    description: string;
    timeLimitMinutes: number;
    deadline?: string;
    proctoringStrict?: boolean;
    questions?: Question[];
    questionCount?: number;
    createdBy?: string;
    createdById?: string;
    isPublished?: boolean;
    assignedStudentIds?: string[];
  }): AssessmentTemplate {
    const requestedCount = [30, 50].includes(Number(params.questionCount))
      ? Number(params.questionCount)
      : Array.isArray(params.questions) && params.questions.length > 0
      ? params.questions.length
      : 30;

    const rawQuestions = this.buildDomainQuestionSet(
      params.domainId,
      requestedCount,
      Array.isArray(params.questions) && params.questions.length > 0 ? params.questions : undefined
    );

    const normalizedQuestions: Question[] = rawQuestions.map((q, idx) => ({
      ...q,
      id: q.id || `${makeSecureId("q-tmpl")}-${idx}`,
      questionType: q.questionType === "fill_blank" ? "fill_blank" : "mcq",
      options: q.questionType === "fill_blank" ? [] : q.options || [],
      correctAnswer:
        q.questionType === "fill_blank"
          ? String(q.correctAnswer || "").trim()
          : resolveCorrectAnswerText(q) || q.correctAnswer || ""
    }));

    const safeTimeLimit = Math.min(
      Math.max(Number(params.timeLimitMinutes) || (normalizedQuestions.length >= 50 ? 50 : 30), 5),
      240
    );

    const template: AssessmentTemplate = {
      id: makeSecureId("template"),
      domainId: params.domainId,
      title: String(params.title || "Assessment").trim().slice(0, 180),
      description: String(params.description || "").trim().slice(0, 2000),
      timeLimitMinutes: safeTimeLimit,
      deadline: params.deadline || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      proctoringStrict: params.proctoringStrict ?? true,
      questions: normalizedQuestions,
      createdBy: params.createdBy || "Administrator",
      createdById: params.createdById,
      createdAt: new Date().toISOString(),
      isPublished: params.isPublished ?? true,
      ...(Array.isArray(params.assignedStudentIds)
        ? { assignedStudentIds: params.assignedStudentIds.map((id) => String(id)) }
        : {}),
    };
    this.data.assessmentTemplates.push(template);
    this.save();
    return template;
  }

  public updateAssessmentTemplate(id: string, updates: Partial<AssessmentTemplate>): AssessmentTemplate {
    const t = this.getAssessmentTemplate(id);
    if (!t) throw new Error("Assessment template not found");
    if (updates.title !== undefined && String(updates.title).trim()) {
      t.title = String(updates.title).trim().slice(0, 180);
    }
    if (updates.description !== undefined) {
      t.description = String(updates.description).trim().slice(0, 2000);
    }
    if (updates.timeLimitMinutes !== undefined) {
      const limit = Number(updates.timeLimitMinutes);
      if (Number.isFinite(limit) && limit >= 5 && limit <= 240) {
        t.timeLimitMinutes = Math.round(limit);
      }
    }
    if (updates.deadline !== undefined) {
      t.deadline = String(updates.deadline).trim();
    }
    if (typeof updates.proctoringStrict === "boolean") {
      t.proctoringStrict = updates.proctoringStrict;
    }
    if (typeof updates.isPublished === "boolean") {
      t.isPublished = updates.isPublished;
    }
    if (Array.isArray(updates.assignedStudentIds)) {
      t.assignedStudentIds = updates.assignedStudentIds.map((sid) => String(sid));
    }
    if (Array.isArray(updates.questions) && updates.questions.length > 0) {
      t.questions = updates.questions;
    }
    this.save();
    return t;
  }

  public deleteAssessmentTemplate(id: string): boolean {
    const idx = this.data.assessmentTemplates.findIndex(t => t.id === id);
    if (idx === -1) return false;
    this.data.assessmentTemplates.splice(idx, 1);
    this.save();
    return true;
  }

  public getAssessmentSubmissions(allowedStudentIds?: Set<string>): Array<any> {
    const results = (this.data.assessmentResults || []).filter(
      (res) => !allowedStudentIds || allowedStudentIds.has(res.studentId)
    );
    return results.map(res => {
      const student = this.getUserById(res.studentId);
      const assessment = this.data.assessments.find(a => a.id === res.assessmentId);
      const domain = assessment ? this.getDomainById(assessment.domainId) : undefined;
      
      let correctCount = 0;
      let totalCount = assessment?.questions?.length || 0;
      if (res.topicBreakdown) {
        Object.values(res.topicBreakdown).forEach((tb: any) => {
          correctCount += tb.correct || 0;
        });
      }

      return {
        id: res.id,
        assessmentId: res.assessmentId,
        studentId: res.studentId,
        studentName: student?.name || "Enrolled Student",
        studentEmail: student?.email || "",
        assessmentTitle: assessment?.title || "Competency Assessment",
        courseName: domain?.name || "Curriculum Domain",
        score: res.overallScore,
        completedAt: res.completedAt,
        correctAnswers: correctCount,
        totalQuestions: totalCount,
        autoSubmittedReason: res.autoSubmittedReason || assessment?.autoSubmittedReason || null
      };
    }).sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  }

  // ==================== STUDENT ASSESSMENTS ====================

  public createAssessment(
    studentId: string, 
    domainId: string, 
    customQuestions?: Question[], 
    templateId?: string,
    timeLimitMinutes?: number,
    deadline?: string,
    questionCount?: number
  ): Assessment {
    let selectedQuestions: Question[] = [];
    let title = "Standard Competency Assessment";

    if (templateId) {
      const template = this.getAssessmentTemplate(templateId);
      if (template) {
        selectedQuestions = Array.isArray(template.questions) ? template.questions : [];
        title = template.title;
        timeLimitMinutes = template.timeLimitMinutes;
        deadline = template.deadline;
      }
    }

    const domain = this.getDomainById(domainId);
    if (domain && !title.includes(domain.name)) {
      title = `${domain.name} Skill Evaluation`;
    }

    if (selectedQuestions.length === 0) {
      const targetCount = questionCount
        ? Math.min(Math.max(Number(questionCount), 5), 50)
        : customQuestions && customQuestions.length > 0
        ? customQuestions.length
        : 30;
      selectedQuestions = this.buildDomainQuestionSet(domainId, targetCount, customQuestions);
    }

    const rawLimit =
      timeLimitMinutes !== undefined && Number.isFinite(Number(timeLimitMinutes))
        ? Math.min(Math.max(Math.round(Number(timeLimitMinutes)), 5), 180)
        : selectedQuestions.length >= 50
        ? 50
        : selectedQuestions.length >= 30
        ? 30
        : 15;
    const resolvedTimeLimit = templateId && this.getAssessmentTemplate(templateId)
      ? this.getAssessmentTemplate(templateId)!.timeLimitMinutes
      : rawLimit;

    const assessmentId = makeSecureId("assess");
    const newAssessment: Assessment = {
      id: assessmentId,
      templateId,
      title,
      studentId,
      domainId,
      status: "started",
      startedAt: new Date().toISOString(),
      questions: selectedQuestions.map((q, idx) => ({
        ...q,
        id: q.id || `q-${assessmentId}-${idx}`,
        assessmentId,
        questionType: q.questionType === "fill_blank" ? "fill_blank" : "mcq",
        options: q.questionType === "fill_blank" ? [] : q.options || [],
        correctAnswer:
          q.questionType === "fill_blank"
            ? String(q.correctAnswer || "").trim()
            : resolveCorrectAnswerText(q) || q.correctAnswer || ""
      })),
      answers: {},
      timeLimitMinutes: resolvedTimeLimit,
      deadline: templateId && this.getAssessmentTemplate(templateId)
        ? this.getAssessmentTemplate(templateId)!.deadline
        : domain?.deadline
    };

    this.data.assessments.push(newAssessment);
    this.save();
    return newAssessment;
  }

  public getAssessment(id: string): Assessment | undefined {
    return this.data.assessments.find(a => a.id === id);
  }

  public submitAssessment(assessmentId: string, studentAnswers: Record<string, string>, autoSubmittedReason?: string): AssessmentResult {
    const assessment = this.getAssessment(assessmentId);
    if (!assessment) {
      const err: any = new Error("Assessment not found");
      err.statusCode = 404;
      throw err;
    }

    if (assessment.status === "completed") {
      const err: any = new Error("This assessment has already been submitted and cannot be modified.");
      err.statusCode = 409;
      throw err;
    }

    // Keep only answers corresponding to real questions on this assessment
    const validQuestionIds = new Set(assessment.questions.map((q) => q.id));
    const sanitizedAnswers: Record<string, string> = {};
    if (studentAnswers && typeof studentAnswers === "object" && !Array.isArray(studentAnswers)) {
      for (const [qId, val] of Object.entries(studentAnswers)) {
        if (!validQuestionIds.has(qId)) continue;
        if (typeof val === "string") {
          sanitizedAnswers[qId] = val.slice(0, 1000);
        }
      }
    }

    // Enforce server-side timer with a 120-second network grace window
    let effectiveAutoReason = autoSubmittedReason ? String(autoSubmittedReason).slice(0, 120) : undefined;
    if (assessment.timeLimitMinutes && assessment.startedAt) {
      const startedMs = Date.parse(assessment.startedAt);
      const allowedMs = (assessment.timeLimitMinutes * 60 + 120) * 1000;
      if (Number.isFinite(startedMs) && Date.now() - startedMs > allowedMs) {
        effectiveAutoReason = effectiveAutoReason || "time_expired";
      }
    }

    assessment.status = "completed";
    assessment.submittedAt = new Date().toISOString();
    assessment.answers = sanitizedAnswers;
    if (effectiveAutoReason) {
      assessment.autoSubmittedReason = effectiveAutoReason;
    }

    let correctCount = 0;
    const totalCount = assessment.questions.length;
    const topicBreakdown: Record<string, { competencyId: string; competencyName: string; correct: number; total: number; percentage: number }> = {};

    assessment.questions.forEach(q => {
      const isCorrect = isAnswerCorrect(q, sanitizedAnswers[q.id]);
      
      if (isCorrect) {
        correctCount++;
      }

      const comp = this.getCompetency(q.competencyId);
      const compName = comp ? comp.name : "Core Topic";

      if (!topicBreakdown[q.competencyId]) {
        topicBreakdown[q.competencyId] = {
          competencyId: q.competencyId,
          competencyName: compName,
          correct: 0,
          total: 0,
          percentage: 0
        };
      }

      topicBreakdown[q.competencyId].total++;
      if (isCorrect) {
        topicBreakdown[q.competencyId].correct++;
      }
    });

    const overallScore = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    assessment.score = overallScore;

    Object.keys(topicBreakdown).forEach(compId => {
      const tb = topicBreakdown[compId];
      tb.percentage = tb.total > 0 ? Math.round((tb.correct / tb.total) * 100) : 0;
    });

    const resultId = makeSecureId("result");
    const result: AssessmentResult = {
      id: resultId,
      assessmentId,
      studentId: assessment.studentId,
      overallScore,
      completedAt: new Date().toISOString(),
      topicBreakdown,
      autoSubmittedReason: effectiveAutoReason,
      assessment: assessment // include full assessment with answers revealed for review
    };

    this.data.assessmentResults.push(result);

    // Save skill gaps and recommendations directly into database tables
    this.updateSkillGapsAndRecommendations(assessment.studentId, assessment.domainId, topicBreakdown);

    this.save();
    return result;
  }

  public updateSkillGapsAndRecommendations(
    studentId: string, 
    domainId: string, 
    topicBreakdown: Record<string, { competencyId: string; competencyName: string; correct: number; total: number; percentage: number }>
  ) {
    Object.keys(topicBreakdown).forEach(compId => {
      const tb = topicBreakdown[compId];
      const score = tb.percentage;

      let level: 'Weak' | 'Moderate' | 'Strong' = "Moderate";
      let priority: 'High' | 'Medium' | 'Low' = "Medium";
      let reason = "";

      if (score < 50) {
        level = "Weak";
        priority = "High";
        reason = `Scored ${score}% in ${tb.competencyName}. Critical competency gap requiring immediate review.`;
      } else if (score < 80) {
        level = "Moderate";
        priority = "Medium";
        reason = `Scored ${score}% in ${tb.competencyName}. Foundational understanding exists; recommended targeted exercises to reach mastery.`;
      } else {
        level = "Strong";
        priority = "Low";
        reason = `Scored ${score}% in ${tb.competencyName}. High proficiency demonstrated.`;
      }

      // 1. Update or Insert Skill Gap in this.data.skillGaps
      const existingGap = this.data.skillGaps.find(g => g.studentId === studentId && g.competencyId === compId);
      if (existingGap) {
        existingGap.score = score;
        existingGap.level = level;
        existingGap.priority = priority;
        existingGap.reason = reason;
        existingGap.updatedAt = new Date().toISOString();
      } else {
        this.data.skillGaps.push({
          id: `gap-${Math.random().toString(36).substr(2, 9)}`,
          studentId,
          competencyId: compId,
          competencyName: tb.competencyName,
          domainId,
          score,
          level,
          priority,
          reason,
          updatedAt: new Date().toISOString()
        });
      }

      // 2. Add Recommendations for Weak/Moderate competencies directly to this.data.recommendations
      if (level === "Weak" || level === "Moderate") {
        const compResources = this.data.learningResources.filter(r => r.competencyId === compId);
        const matchingResources = compResources.length > 0
          ? compResources
          : this.data.learningResources.filter(r => r.domainId === domainId).slice(0, 2);

        matchingResources.forEach(res => {
          const alreadyRecommended = this.data.recommendations.some(r => r.studentId === studentId && r.resourceId === res.id);
          if (!alreadyRecommended) {
            this.data.recommendations.push({
              id: `rec-${Math.random().toString(36).substr(2, 9)}`,
              studentId,
              competencyId: compId,
              competencyName: tb.competencyName,
              resourceId: res.id,
              customTitle: res.title,
              customDescription: res.description,
              customUrl: res.url,
              reason: `Targeted to overcome your ${level.toLowerCase()} competency gap (${score}%) in ${tb.competencyName}.`,
              priority,
              createdAt: new Date().toISOString(),
              completed: false
            });
          }
        });
      }
    });

    this.save();
  }

  // ==================== SKILL GAPS & RECOMMENDATIONS ====================

  public getSkillGaps(studentId: string): SkillGap[] {
    return this.data.skillGaps.filter(g => g.studentId === studentId);
  }

  public getRecommendations(studentId: string): Recommendation[] {
    return this.data.recommendations.filter(r => r.studentId === studentId);
  }

  public getStudentAnalysis(allowedStudentIds?: Set<string>): Array<any> {
    const students = this.data.users.filter(
      (u) => u.role === "student" && (!allowedStudentIds || allowedStudentIds.has(u.id))
    );
    return students.map(student => {
      const attempts = (this.data.assessmentResults || []).filter(r => r.studentId === student.id);
      const skillGaps = this.getSkillGaps(student.id);
      const recommendations = this.getRecommendations(student.id);

      const totalAttempts = attempts.length;
      const avgScore = totalAttempts > 0 
        ? Math.round(attempts.reduce((acc, curr) => acc + (curr.overallScore || 0), 0) / totalAttempts) 
        : 0;

      const weakGaps = skillGaps.filter(g => g.level === "Weak");
      const strongGaps = skillGaps.filter(g => g.level === "Strong");

      return {
        studentId: student.id,
        name: student.name,
        email: student.email,
        enrolledCoursesCount: student.enrolledCourseIds?.length || 0,
        attendedAssessmentsCount: totalAttempts,
        averageScore: avgScore,
        weakCompetenciesCount: weakGaps.length,
        strongCompetenciesCount: strongGaps.length,
        pendingRecommendationsCount: recommendations.filter(r => !r.completed).length,
        recentAttempts: attempts.slice(0, 5).map(a => ({
          assessmentId: a.assessmentId,
          score: a.overallScore,
          completedAt: a.completedAt
        }))
      };
    });
  }

  public resetStudentAssessments(studentId: string): boolean {
    this.data.assessmentResults = (this.data.assessmentResults || []).filter(r => r.studentId !== studentId);
    this.data.assessments = (this.data.assessments || []).filter(a => a.studentId !== studentId);
    this.data.skillGaps = (this.data.skillGaps || []).filter(g => g.studentId !== studentId);
    this.save();
    return true;
  }

  public completeRecommendation(recommendationId: string): boolean {
    const rec = this.data.recommendations.find(r => r.id === recommendationId);
    if (rec) {
      rec.completed = true;
      this.save();
      return true;
    }
    return false;
  }

  // ==================== MATERIALS & QUIZZES ====================

  public addMaterial(studentId: string, fileName: string, fileType: string, content: string): Material {
    const newMaterial: Material = {
      id: makeSecureId("mat"),
      studentId,
      fileName: String(fileName || "Untitled").trim().slice(0, 180),
      fileType: String(fileType || "text/plain").trim().slice(0, 80),
      content: String(content || ""),
      processingStatus: "completed",
      createdAt: new Date().toISOString()
    };
    this.data.materials.push(newMaterial);
    this.save();
    return newMaterial;
  }

  public getMaterials(studentId: string): Material[] {
    return this.data.materials.filter(m => m.studentId === studentId);
  }

  public getMaterial(id: string): Material | undefined {
    return this.data.materials.find(m => m.id === id);
  }

  public createQuiz(studentId: string, materialId: string | undefined, title: string, questions: QuizQuestion[]): Quiz {
    const quizId = makeSecureId("quiz");
    const questionsWithIds = questions.map((q, idx) => ({
      ...q,
      id: `quiz-q-${quizId}-${idx}`,
      quizId
    }));

    const newQuiz: Quiz = {
      id: quizId,
      studentId,
      materialId,
      title,
      status: "draft",
      createdAt: new Date().toISOString(),
      questions: questionsWithIds
    };

    this.data.quizzes.push(newQuiz);
    this.save();
    return newQuiz;
  }

  public getQuizzes(studentId: string): Quiz[] {
    return this.data.quizzes.filter(q => q.studentId === studentId);
  }

  public getQuiz(id: string): Quiz | undefined {
    return this.data.quizzes.find(q => q.id === id);
  }

  public submitQuizAttempt(quizId: string, studentId: string, studentAnswers: Record<string, string>): QuizAttempt {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error("Quiz not found");

    const validQuestionIds = new Set(quiz.questions.map((q) => q.id));
    const sanitizedAnswers: Record<string, string> = {};
    if (studentAnswers && typeof studentAnswers === "object" && !Array.isArray(studentAnswers)) {
      for (const [qId, val] of Object.entries(studentAnswers)) {
        if (validQuestionIds.has(qId) && typeof val === "string") {
          sanitizedAnswers[qId] = val.slice(0, 1000);
        }
      }
    }

    let correctCount = 0;
    quiz.questions.forEach(q => {
      if (isAnswerCorrect(q, sanitizedAnswers[q.id])) {
        correctCount++;
      }
    });

    const score = quiz.questions.length > 0 ? Math.round((correctCount / quiz.questions.length) * 100) : 0;
    quiz.status = "completed";
    const attempt: QuizAttempt = {
      id: makeSecureId("attempt"),
      quizId,
      studentId,
      score,
      answers: sanitizedAnswers,
      startedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      completedAt: new Date().toISOString()
    };

    this.data.quizAttempts.push(attempt);
    this.save();
    return attempt;
  }

  // ==================== PROGRESS & ACADEMIC REPORTS ====================

  public getProgressSummary(studentId: string): ProgressSummary {
    const gaps = this.getSkillGaps(studentId);
    const attempts = this.data.assessments.filter(a => a.studentId === studentId && a.status === "completed");
    const quizList = this.data.quizAttempts.filter(qa => qa.studentId === studentId);
    const recs = this.getRecommendations(studentId);

    const topicScores = gaps.map(g => ({
      competencyId: g.competencyId,
      competencyName: g.competencyName,
      score: g.score,
      level: g.level
    }));

    const avgCompetency = topicScores.length > 0
      ? Math.round(topicScores.reduce((acc, curr) => acc + curr.score, 0) / topicScores.length)
      : (attempts.length > 0 ? Math.round(attempts.reduce((a, b) => a + (b.score || 0), 0) / attempts.length) : 0);

    const assessmentHistory = attempts.map(att => {
      const domain = this.getDomainById(att.domainId);
      return {
        id: att.id,
        domainName: att.title || domain?.name || "Skill Evaluation",
        score: att.score || 0,
        date: att.submittedAt || att.startedAt
      };
    }).reverse();

    const quizHistory = quizList.map(qa => {
      const q = this.getQuiz(qa.quizId);
      return {
        id: qa.id,
        quizTitle: q?.title || "Quiz Evaluation",
        score: qa.score,
        date: qa.completedAt
      };
    }).reverse();

    return {
      overallCompetency: avgCompetency,
      topicScores,
      assessmentHistory,
      quizHistory,
      streakDays: attempts.length > 0 ? Math.min(attempts.length + 1, 7) : 0,
      completedResourcesCount: recs.filter(r => r.completed).length
    };
  }

  // User-wise Assessment Reports for Admin & Teachers
  public getStudentAssessmentReports(allowedStudentIds?: Set<string>): StudentAssessmentReport[] {
    const students = this.data.users.filter(
      (u) => u.role === "student" && (!allowedStudentIds || allowedStudentIds.has(u.id))
    );
    return students.map(student => {
      const studentAssessments = this.data.assessments.filter(a => a.studentId === student.id && a.status === "completed");
      const avg = studentAssessments.length > 0
        ? Math.round(studentAssessments.reduce((acc, curr) => acc + (curr.score || 0), 0) / studentAssessments.length)
        : 0;

      const gaps = this.getSkillGaps(student.id);
      const weakCount = gaps.filter(g => g.level === "Weak").length;
      const strongCount = gaps.filter(g => g.level === "Strong").length;

      const topicBreakdowns = gaps.map(g => ({
        competencyName: g.competencyName,
        domainName: this.getDomainById(g.domainId)?.name || "Curriculum Domain",
        score: g.score
      }));

      const attempts = studentAssessments.map(a => {
        const result = this.data.assessmentResults.find(ar => ar.assessmentId === a.id);
        return {
          assessment: a,
          result
        };
      }).reverse();

      return {
        student: { ...student, passwordHash: undefined },
        assessmentCount: studentAssessments.length,
        averageScore: avg,
        lastAssessmentDate: studentAssessments[studentAssessments.length - 1]?.submittedAt,
        weakTopicsCount: weakCount,
        strongTopicsCount: strongCount,
        topicBreakdowns,
        attempts
      };
    });
  }

  public getSingleStudentReport(studentId: string): StudentAssessmentReport | null {
    const student = this.getUserById(studentId);
    if (!student) return null;

    const studentAssessments = this.data.assessments.filter(a => a.studentId === student.id && a.status === "completed");
    const avg = studentAssessments.length > 0
      ? Math.round(studentAssessments.reduce((acc, curr) => acc + (curr.score || 0), 0) / studentAssessments.length)
      : 0;

    const gaps = this.getSkillGaps(student.id);
    const weakCount = gaps.filter(g => g.level === "Weak").length;
    const strongCount = gaps.filter(g => g.level === "Strong").length;

    const topicBreakdowns = gaps.map(g => ({
      competencyName: g.competencyName,
      domainName: this.getDomainById(g.domainId)?.name || "Curriculum Domain",
      score: g.score
    }));

    const attempts = studentAssessments.map(a => {
      const result = this.data.assessmentResults.find(ar => ar.assessmentId === a.id);
      return {
        assessment: a,
        result
      };
    }).reverse();

    return {
      student: { ...student, passwordHash: undefined },
      assessmentCount: studentAssessments.length,
      averageScore: avg,
      lastAssessmentDate: studentAssessments[studentAssessments.length - 1]?.submittedAt,
      weakTopicsCount: weakCount,
      strongTopicsCount: strongCount,
      topicBreakdowns,
      attempts
    };
  }

  // ==================== LOGS & TELEMETRY ====================

  public addAIGenerationLog(log: Omit<AIGenerationLog, "id" | "createdAt">) {
    this.data.aiGenerationLogs.push({
      ...log,
      id: makeSecureId("log"),
      createdAt: new Date().toISOString()
    });
    // Keep max 200 logs
    if (this.data.aiGenerationLogs.length > 200) {
      this.data.aiGenerationLogs.shift();
    }
    this.save();
  }

  public getAIGenerationLogs(): AIGenerationLog[] {
    return [...this.data.aiGenerationLogs].reverse();
  }

  // ==================== AI TUTOR CONVERSATIONS ====================

  public getAITutorConversations(studentId: string): AITutorConversation[] {
    return this.data.aiTutorConversations.filter(c => c.studentId === studentId);
  }

  public getAITutorConversation(id: string): AITutorConversation | undefined {
    return this.data.aiTutorConversations.find(c => c.id === id);
  }

  public createAITutorConversation(studentId: string, title: string, domainId?: string, competencyId?: string): AITutorConversation {
    const newConv: AITutorConversation = {
      id: makeSecureId("conv"),
      studentId,
      domainId,
      competencyId,
      title: String(title || "New Study Chat").trim().slice(0, 120),
      createdAt: new Date().toISOString(),
      messages: []
    };
    this.data.aiTutorConversations.push(newConv);
    this.save();
    return newConv;
  }

  public addAITutorMessage(conversationId: string, role: 'user' | 'model', content: string): AITutorConversation | undefined {
    const conv = this.getAITutorConversation(conversationId);
    if (conv) {
      conv.messages.push({
        id: makeSecureId("msg"),
        conversationId,
        role,
        content,
        timestamp: new Date().toISOString()
      });
      this.save();
    }
    return conv;
  }

  public updateAITutorConversationTitle(conversationId: string, title: string): AITutorConversation | undefined {
    const conv = this.getAITutorConversation(conversationId);
    if (conv && title.trim()) {
      conv.title = title.trim();
      this.save();
    }
    return conv;
  }

  public deleteAITutorConversation(conversationId: string, studentId?: string): boolean {
    const idx = this.data.aiTutorConversations.findIndex(c =>
      c.id === conversationId && (!studentId || c.studentId === studentId)
    );
    if (idx === -1) return false;
    this.data.aiTutorConversations.splice(idx, 1);
    this.save();
    return true;
  }

  public getStudentTutorContext(studentId: string): StudentTutorContext {
    const user = this.getUserById(studentId);
    const enrolledIds = Array.isArray(user?.enrolledCourseIds) ? user.enrolledCourseIds : [];

    // Prefer explicitly enrolled courses; if user is faculty/admin or has none, fall back to visible domains
    const enrolledDomainList = enrolledIds.length > 0
      ? this.data.domains.filter(d => enrolledIds.includes(d.id))
      : this.data.domains.filter(d => d.appliedToAll !== false).slice(0, 4);

    const enrolledCourses = enrolledDomainList.map(d => {
      const comps = this.getCompetenciesByDomain(d.id).map(c => c.name);
      const topics = (d.topics && d.topics.length > 0) ? d.topics : comps;
      return {
        id: d.id,
        name: d.name,
        description: d.description,
        topics,
        competencies: comps
      };
    });

    const completedAssessments = this.data.assessments
      .filter(a => a.studentId === studentId && a.status === "completed")
      .sort((a, b) => new Date(b.submittedAt || b.startedAt).getTime() - new Date(a.submittedAt || a.startedAt).getTime());

    const assessmentHistory: TutorAssessmentSummary[] = completedAssessments.slice(0, 10).map(att => {
      const domain = this.getDomainById(att.domainId);
      const result = this.data.assessmentResults.find(ar => ar.assessmentId === att.id);
      const weakTopics = result
        ? Object.values(result.topicBreakdown)
            .filter(tb => tb.percentage < 70)
            .sort((a, b) => a.percentage - b.percentage)
            .map(tb => `${tb.competencyName} (${tb.percentage}%)`)
        : [];
      return {
        id: att.id,
        title: att.title || `${domain?.name || "Course"} Assessment`,
        domainId: att.domainId,
        domainName: domain?.name || "Course Assessment",
        score: att.score ?? result?.overallScore ?? 0,
        totalQuestions: att.questions.length,
        date: att.submittedAt || att.startedAt,
        weakTopics
      };
    });

    const recentMistakes: TutorMissedQuestionSummary[] = [];
    for (const att of completedAssessments.slice(0, 3)) {
      if (recentMistakes.length >= 6) break;
      const domainName = this.getDomainById(att.domainId)?.name || "Course";
      const answers = att.answers || {};
      for (const q of att.questions) {
        if (recentMistakes.length >= 6) break;
        const studentAns = answers[q.id];
        if (!isAnswerCorrect(q, studentAns)) {
          const comp = this.getCompetency(q.competencyId);
          recentMistakes.push({
            assessmentTitle: att.title || `${domainName} Assessment`,
            domainName,
            questionText: q.questionText,
            studentAnswer: studentAns ? String(studentAns) : "No answer provided",
            correctAnswer: resolveCorrectAnswerText(q) || q.correctAnswer,
            explanation: q.explanation,
            competencyName: comp?.name
          });
        }
      }
    }

    const gaps = this.getSkillGaps(studentId);
    const weakAreas = [...gaps]
      .sort((a, b) => a.score - b.score)
      .map(g => ({
        competencyId: g.competencyId,
        competencyName: g.competencyName,
        domainName: this.getDomainById(g.domainId)?.name || "Course",
        score: g.score,
        level: g.level,
        priority: g.priority
      }));

    const summary = this.getProgressSummary(studentId);
    const pendingRecommendations = this.getRecommendations(studentId)
      .filter(r => !r.completed)
      .slice(0, 6)
      .map(r => ({
        id: r.id,
        title: r.customTitle || r.competencyName || "Study Unit",
        competencyName: r.competencyName || "Core Competency",
        url: r.customUrl
      }));

    return {
      studentName: user?.name || "Student",
      overallMastery: summary.overallCompetency || 0,
      enrolledCourses,
      assessmentHistory,
      weakAreas,
      recentMistakes,
      pendingRecommendations
    };
  }
}

export const db = new Database();
