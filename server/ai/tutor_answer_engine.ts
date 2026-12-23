import { StudentTutorContext } from "../../src/types";

export interface TutorContext {
  domainName?: string;
  weakCompetencies?: string[];
  learningPreferences?: string;
  studentContext?: StudentTutorContext;
  history?: Array<{ role: "user" | "model"; content: string }>;
}

function stripHtml(text: string): string {
  return String(text || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "GrowthMasteryTutor/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface WebConceptSummary {
  title: string;
  summary: string;
  url: string;
  source: string;
}

async function lookupConceptFromWeb(rawTerm: string): Promise<WebConceptSummary | null> {
  const term = rawTerm
    .replace(/^(what\s+is|explain|define|describe|tell\s+me\s+about|how\s+does|how\s+to\s+use)\s+/i, "")
    .replace(/\b(work|works|mean|means|in\s+programming|in\s+cs|in\s+computer\s+science)\b/gi, "")
    .replace(/[?!.]+$/g, "")
    .trim();

  if (!term || term.length < 2) return null;

  const [wikiSearch, mdnData, msData] = await Promise.all([
    fetchJsonWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(term)}&limit=3&namespace=0&format=json`
    ),
    fetchJsonWithTimeout(
      `https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(term)}&locale=en-US`
    ),
    fetchJsonWithTimeout(
      `https://learn.microsoft.com/api/search?search=${encodeURIComponent(term)}&locale=en-us&$top=2`
    ),
  ]);

  // Prefer Wikipedia REST summary for crisp conceptual definitions
  if (Array.isArray(wikiSearch) && Array.isArray(wikiSearch[1]) && wikiSearch[1].length > 0) {
    const candidateTitle = String(wikiSearch[1][0]);
    const summaryData = await fetchJsonWithTimeout(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidateTitle.replace(/\s+/g, "_"))}`
    );
    if (summaryData?.extract && !String(summaryData.type || "").includes("disambiguation")) {
      return {
        title: summaryData.title || candidateTitle,
        summary: String(summaryData.extract).trim(),
        url: summaryData.content_urls?.desktop?.page || wikiSearch[3]?.[0] || "",
        source: "Wikipedia",
      };
    }
  }

  if (mdnData && Array.isArray(mdnData.documents) && mdnData.documents[0]?.summary) {
    const doc = mdnData.documents[0];
    return {
      title: stripHtml(doc.title || term),
      summary: stripHtml(doc.summary),
      url: doc.mdn_url ? `https://developer.mozilla.org${doc.mdn_url}` : "",
      source: "MDN Web Docs",
    };
  }

  if (msData && Array.isArray(msData.results) && msData.results[0]?.description) {
    const r = msData.results[0];
    return {
      title: stripHtml(r.title || term),
      summary: stripHtml(r.description),
      url: r.url || "",
      source: "Microsoft Learn",
    };
  }

  return null;
}

function buildPersonalizedContextResponse(lower: string, ctx: StudentTutorContext): string | null {
  const wantsCourses =
    lower.includes("enrolled") ||
    lower.includes("my course") ||
    lower.includes("my syllabus") ||
    lower.includes("what courses");

  const wantsMistakes =
    lower.includes("mistake") ||
    lower.includes("wrong") ||
    lower.includes("incorrect") ||
    lower.includes("missed") ||
    lower.includes("what did i miss");

  const wantsAssessmentOrImprovement =
    lower.includes("weak") ||
    lower.includes("weakest") ||
    lower.includes("improve") ||
    lower.includes("better score") ||
    lower.includes("study plan") ||
    lower.includes("my progress") ||
    lower.includes("my score") ||
    lower.includes("assessment history") ||
    lower.includes("my assessment") ||
    lower.includes("what should i study") ||
    lower.includes("where should i start") ||
    lower.includes("coach me") ||
    lower.includes("review my");

  if (!wantsCourses && !wantsMistakes && !wantsAssessmentOrImprovement) {
    return null;
  }

  // Specific: Reviewing recent missed exam questions
  if (wantsMistakes) {
    if (ctx.recentMistakes.length === 0) {
      if (ctx.assessmentHistory.length === 0) {
        return `You haven't completed any assessments yet across your ${ctx.enrolledCourses.length} enrolled course(s)${
          ctx.enrolledCourses.length > 0 ? ` (${ctx.enrolledCourses.map((c) => c.name).join(", ")})` : ""
        }.\n\nTake your first diagnostic assessment in the **Skill Assessment** tab, and I will automatically inspect every missed question and build a tailored review plan for you!`;
      }
      return `Great news, ${ctx.studentName} — you didn't miss any questions in your most recent graded assessments! Your overall mastery is currently **${ctx.overallMastery}%**. Would you like an advanced challenge problem in **${
        ctx.enrolledCourses[0]?.name || "your current course"
      }**?`;
    }

    const items = ctx.recentMistakes
      .slice(0, 4)
      .map((m, idx) => {
        const lines = [
          `**${idx + 1}. [${m.domainName}${m.competencyName ? ` · ${m.competencyName}` : ""}]** ${m.questionText}`,
          `- **Your Answer:** \`${m.studentAnswer}\``,
          `- **Correct Answer:** \`${m.correctAnswer}\``,
        ];
        if (m.explanation) {
          lines.push(`- **Why:** ${m.explanation}`);
        }
        return lines.join("\n");
      })
      .join("\n\n");

    return `Here is a breakdown of the exact questions you missed in your recent assessments:\n\n${items}\n\nWould you like me to quiz you on **${
      ctx.recentMistakes[0]?.competencyName || ctx.recentMistakes[0]?.domainName
    }** with a fresh practice problem to lock this in?`;
  }

  // Specific: Enrolled courses list
  if (wantsCourses && !wantsAssessmentOrImprovement) {
    if (ctx.enrolledCourses.length === 0) {
      return `You are not currently enrolled in any courses yet. Visit the **Courses** tab to enroll in a learning track, and I will tailor all explanations and study plans to your active syllabus.`;
    }
    const courseLines = ctx.enrolledCourses
      .map((c, idx) => {
        const topicText = c.topics.length > 0 ? c.topics.slice(0, 5).join(", ") : "Core Fundamentals";
        return `${idx + 1}. **${c.name}** — Key topics: ${topicText}`;
      })
      .join("\n");

    const latestAttempt = ctx.assessmentHistory[0];
    const scoreSummary = latestAttempt
      ? `\n\n**Latest Assessment:** ${latestAttempt.title} — **${latestAttempt.score}%** (${latestAttempt.totalQuestions} questions)`
      : "";

    return `Here are your currently active enrolled courses (${ctx.enrolledCourses.length}):\n\n${courseLines}${scoreSummary}\n\nWhich course or topic would you like to dive into next?`;
  }

  // Full Personalized Assessment History + Enrolled Courses + Improvement Roadmap
  const sections: string[] = [];
  sections.push(
    `Here is your personalized diagnostic study plan based on your **${ctx.enrolledCourses.length} enrolled course(s)** and **${ctx.assessmentHistory.length} completed assessment(s)** (Overall Mastery: **${ctx.overallMastery}%**):`
  );

  if (ctx.enrolledCourses.length > 0) {
    sections.push(
      `**Active Courses:**\n${ctx.enrolledCourses
        .slice(0, 4)
        .map((c) => `- **${c.name}** (${c.topics.slice(0, 4).join(", ") || "Core track"})`)
        .join("\n")}`
    );
  }

  if (ctx.assessmentHistory.length > 0) {
    sections.push(
      `**Recent Assessment History:**\n${ctx.assessmentHistory
        .slice(0, 4)
        .map((a) => {
          const weakNote = a.weakTopics.length > 0 ? ` · Needs review: ${a.weakTopics.slice(0, 2).join(", ")}` : " · Strong performance";
          return `- **${a.title}**: **${a.score}%** (${a.totalQuestions} Qs)${weakNote}`;
        })
        .join("\n")}`
    );
  }

  const weakOnly = ctx.weakAreas.filter((w) => w.level !== "Strong");
  if (weakOnly.length > 0) {
    sections.push(
      `**Priority Focus Areas to Improve First:**\n${weakOnly
        .slice(0, 4)
        .map((w, i) => `${i + 1}. **${w.competencyName}** (${w.domainName}) — **${w.score}%** (${w.level})`)
        .join("\n")}`
    );
  } else if (ctx.assessmentHistory.length === 0) {
    sections.push(
      `**Recommended Starting Point:**\nYou haven't taken a diagnostic assessment yet. Complete an assessment in **${
        ctx.enrolledCourses[0]?.name || "your enrolled course"
      }** so I can pinpoint your exact topic-by-topic strengths and gaps.`
    );
  }

  if (ctx.pendingRecommendations.length > 0) {
    sections.push(
      `**Next Actionable Study Units:**\n${ctx.pendingRecommendations
        .slice(0, 3)
        .map((r, i) => `${i + 1}. **${r.title}** (${r.competencyName})${r.url ? ` — ${r.url}` : ""}`)
        .join("\n")}`
    );
  }

  sections.push(
    `Ask me to **"Explain ${weakOnly[0]?.competencyName || ctx.enrolledCourses[0]?.topics[0] || "my weakest topic"}"** or click **"Review Missed Questions"** and we will fix those gaps step by step.`
  );

  return sections.join("\n\n");
}

function matchBuiltInKnowledge(trimmed: string, lower: string, context?: TutorContext): string | null {
  // 1. Simple Greetings
  if (/^(hi|hello|hey|greetings|good\s+(morning|afternoon|evening)|howdy|sup|yo)[!.,\s]*$/i.test(trimmed)) {
    const sc = context?.studentContext;
    if (sc && sc.enrolledCourses.length > 0) {
      const topCourse = sc.enrolledCourses[0].name;
      const topWeak = sc.weakAreas.find((w) => w.level === "Weak" || w.level === "Moderate");
      const weakNote = topWeak
        ? ` Looking at your assessment history, your top focus area right now is **${topWeak.competencyName}** (${topWeak.score}%).`
        : "";
      return `Hello${sc.studentName ? `, ${sc.studentName}` : ""}! I'm your AI Study Tutor, synced with your **${topCourse}** track (${sc.overallMastery}% overall mastery).${weakNote}\n\nAsk me any technical question (like *"difference between Python and C"*), ask me to review your missed exam questions, or ask for a personalized study plan!`;
    }
    return `Hello! I'm your AI Computer Science Tutor. Ask me any coding, system design, cloud, or database question — or ask me to analyze your enrolled courses and assessment history!`;
  }

  // 2. Python vs C (exact user example & general Python/C comparison)
  const mentionsPython = /\bpython\b/i.test(lower);
  const mentionsC = /\bc\b/i.test(lower) && !/\bc\+\+/i.test(lower) && !/\bc#/i.test(lower);
  const isCompareIntent =
    lower.includes("difference") ||
    lower.includes("differ") ||
    lower.includes("compare") ||
    lower.includes("comparison") ||
    /\bvs\.?\b/.test(lower) ||
    lower.includes("better than");

  if (mentionsPython && mentionsC && isCompareIntent) {
    return `**Python** and **C** sit at opposite ends of the abstraction spectrum: **C** is a low-level, compiled systems language focused on maximum speed and direct hardware/memory control, whereas **Python** is a high-level, interpreted language built for readability and rapid development.

### Key Differences: Python vs. C

| Dimension | C | Python |
| :--- | :--- | :--- |
| **Execution Model** | Compiled directly to native machine code via \`gcc\` / \`clang\` | Interpreted (compiled to bytecode and executed by the Python VM) |
| **Typing System** | **Static & Weakly Checked** — variable types must be declared explicitly | **Dynamic & Strong** — types are inferred at runtime |
| **Memory Management** | **Manual** — you allocate and free memory using \`malloc()\` / \`free()\` and pointers | **Automatic** — handled by reference counting and a built-in garbage collector |
| **Execution Speed** | Very fast (near hardware speed) | Slower in pure Python loops (often 10x–100x slower unless backed by C extensions like NumPy) |
| **Syntax & Boilerplate** | Uses braces \`{}\`, semicolons \`;\`, headers, and explicit pointers | Uses indentation, minimal boilerplate, and built-in high-level types |
| **Best Use Cases** | Operating systems, embedded firmware, drivers, game engines, compilers | AI/ML, web backends, automation scripts, data engineering |

### Side-by-Side Example: Summing an Array

**In C (Explicit types, fixed array size, compiled):**
\`\`\`c
#include <stdio.h>

int main() {
    int nums[] = {10, 20, 30, 40};
    int sum = 0;
    for (int i = 0; i < 4; i++) {
        sum += nums[i];
    }
    printf("Sum = %d\\n", sum);
    return 0;
}
\`\`\`

**In Python (Dynamic typing, built-in \`sum()\`, zero memory boilerplate):**
\`\`\`python
nums = [10, 20, 30, 40]
total = sum(nums)
print(f"Sum = {total}")
\`\`\`

**When to choose which:** Choose **C** when every microsecond or byte of RAM matters (embedded systems, kernels). Choose **Python** when developer speed, clean abstractions, and rich libraries matter most.

Would you like to dive deeper into **pointers & manual memory in C** or **how Python executes C extensions under the hood**?`;
  }

  // 3. Python vs Java / C++ / JavaScript
  if (mentionsPython && /\bjava\b/i.test(lower) && isCompareIntent) {
    return `**Python** and **Java** are both object-oriented, cross-platform languages, but **Python** prioritizes concise dynamic syntax while **Java** prioritizes static type safety and high-concurrency JVM performance.

| Feature | Python | Java |
| :--- | :--- | :--- |
| **Typing** | Dynamic (\`x = 5\`) | Static (\`int x = 5;\`) |
| **Execution** | Bytecode on CPython interpreter | Compiled to JVM bytecode with JIT optimization |
| **Verbosity** | Minimal (indentation-based) | Explicit classes, types, and access modifiers |
| **Concurrency** | Constrained by GIL for CPU threads (uses \`multiprocessing\` / \`asyncio\`) | True multi-core OS/virtual threads on the JVM |
| **Primary Domains** | Data science, ML, scripting, web APIs | Enterprise backends, Android, distributed microservices |

Want to compare a specific feature like exception handling or OOP classes in Python vs Java?`;
  }

  if (mentionsPython && /\b(javascript|js)\b/i.test(lower) && isCompareIntent) {
    return `**Python** dominates backend systems, automation, and AI/data workflows, while **JavaScript** is the native language of web browsers (and full-stack Node.js web apps).

| Feature | Python | JavaScript |
| :--- | :--- | :--- |
| **Primary Runtime** | Server / Desktop (CPython) | Browser (V8/SpiderMonkey) & Server (Node.js / Deno) |
| **Syntax Style** | Indentation-driven (\`def\`, \`:\`) | C-style braces \`{}\` and \`=>\` arrow functions |
| **Async Model** | Synchronous by default (\`async/await\` optional) | Event-loop & non-blocking asynchronous I/O by default |
| **Package Ecosystem** | \`pip\` / PyPI | \`npm\` |

Would you like an example comparing async functions in Python and JavaScript?`;
  }

  if (mentionsC && /\bc\+\+\b/i.test(lower) && isCompareIntent) {
    return `**C** is a minimal procedural language designed for low-level systems programming, while **C++** extends C with classes, OOP, templates (generic programming), exceptions, and the Standard Template Library (STL).

| Feature | C | C++ |
| :--- | :--- | :--- |
| **Paradigm** | Procedural | Multi-paradigm (Procedural + OOP + Generic + Functional) |
| **Abstractions** | Structs & function pointers | Classes, inheritance, RAII, templates, smart pointers |
| **Memory Safety Tools** | Manual \`malloc\`/\`free\` | RAII destructors, \`std::unique_ptr\`, \`std::vector\` |
| **Standard Library** | Minimal (\`stdio.h\`, \`stdlib.h\`) | Rich STL (\`vector\`, \`unordered_map\`, \`algorithm\`) |

Would you like to see how RAII in C++ prevents memory leaks compared to \`malloc\`/\`free\` in C?`;
  }

  // 4. For vs While loop
  if (isCompareIntent && lower.includes("for") && lower.includes("while")) {
    return `Here is the direct difference between a **for loop** and a **while loop**:

| Feature | \`for\` Loop | \`while\` Loop |
| :--- | :--- | :--- |
| **Best Used For** | Known iteration count or traversing a sequence (list, array, range) | Condition-driven repetition when the number of passes isn't known upfront |
| **Termination** | Stops automatically when sequence ends or counter completes | Repeats until its boolean condition evaluates to false |
| **Infinite Loop Risk** | Low | Higher if you forget to update state inside the loop body |

\`\`\`python
# FOR LOOP: Traverses a known sequence
for item in ["IAM", "VPC", "EC2"]:
    print(item)

# WHILE LOOP: Runs until a state condition changes
retries = 3
while retries > 0:
    print(f"Remaining attempts: {retries}")
    retries -= 1
\`\`\``;
  }

  // 5. Stack vs Heap Memory
  if (isCompareIntent && lower.includes("stack") && lower.includes("heap")) {
    return `The **Stack** and the **Heap** are the two primary memory regions used by running programs:

| Feature | Stack Memory | Heap Memory |
| :--- | :--- | :--- |
| **Structure** | Contiguous LIFO block managed per thread | Unstructured dynamic memory pool shared across threads |
| **Allocation Speed** | Extremely fast (moves a single CPU stack pointer) | Slower (allocator searches for free blocks / GC overhead) |
| **Lifetime** | Automatic — freed immediately when a function returns | Manual (\`free()\`) in C/C++, or Garbage Collected in Python/Java |
| **Stores** | Local primitive variables, function parameters, return addresses | Dynamically sized objects, arrays, structs allocated at runtime |
| **Failure Mode** | **Stack Overflow** (e.g., infinite recursion) | **Memory Leak** or Out-of-Memory error |`;
  }

  // 6. Compiler vs Interpreter
  if (isCompareIntent && lower.includes("compil") && lower.includes("interpret")) {
    return `A **Compiler** translates the entire source program into machine code *before* execution (producing an executable binary), while an **Interpreter** reads and executes code *line by line* (or bytecode instruction by instruction) at runtime.

| Dimension | Compiler (e.g., C, Rust, Go) | Interpreter (e.g., Python, Ruby) |
| :--- | :--- | :--- |
| **Translation Timing** | Ahead-of-time (before running) | At runtime during execution |
| **Runtime Speed** | Very fast native CPU instructions | Slower due to runtime dispatch overhead |
| **Error Detection** | Syntax & type errors caught before running | Errors surface when that line actually executes |
| **Portability** | Binary is OS/CPU-specific | Same source runs anywhere the interpreter exists |`;
  }

  // 7. Process vs Thread
  if (isCompareIntent && lower.includes("process") && lower.includes("thread")) {
    return `A **Process** is an independent executing program with its own isolated memory space, whereas a **Thread** is a lightweight unit of execution running *inside* a process and sharing that process's heap memory.

| Feature | Process | Thread |
| :--- | :--- | :--- |
| **Memory Space** | Isolated (separate virtual address space) | Shared heap/globals within the same process (own stack & registers) |
| **Creation / Switch Cost** | Heavyweight | Lightweight |
| **Communication** | Requires IPC (pipes, sockets, shared memory) | Direct via shared variables (requires locks/mutexes to prevent race conditions) |
| **Fault Isolation** | A crash in one process won't crash another | An unhandled crash in one thread usually terminates the entire process |`;
  }

  // 8. SQL vs NoSQL
  if (isCompareIntent && lower.includes("sql") && lower.includes("nosql")) {
    return `**SQL** databases are relational, schema-first databases ideal for complex joins and ACID transactions, while **NoSQL** databases offer flexible schemas (document, key-value, wide-column, graph) tuned for horizontal scale.

| Dimension | SQL (PostgreSQL, MySQL) | NoSQL (MongoDB, DynamoDB, Redis) |
| :--- | :--- | :--- |
| **Data Model** | Structured tables with rows & foreign keys | JSON documents, key-value pairs, graphs, or column families |
| **Schema** | Rigid predefined schema | Dynamic / schema-flexible |
| **Transactions** | Strong ACID guarantees | Often eventual consistency (tunable ACID in modern systems) |
| **Scaling** | Primarily vertical (with read replicas/sharding) | Designed for horizontal sharding across nodes |`;
  }

  // 9. Authentication vs Authorization / IAM
  if (
    (isCompareIntent && lower.includes("authenticat") && lower.includes("authoriz")) ||
    /\biam\b/i.test(lower)
  ) {
    return `In **Identity and Access Management (IAM)**:
- **Authentication (AuthN)** answers **"Who are you?"** — verifying identity using credentials, MFA, OAuth tokens, or SSH keys.
- **Authorization (AuthZ)** answers **"What are you allowed to do?"** — checking permissions, IAM policies, and roles (RBAC/ABAC) before allowing an action on a resource.

**Core IAM Best Practices:**
1. **Principle of Least Privilege**: Grant only the minimum permissions required for a user or service role.
2. **Role-Based Access**: Attach permissions to roles/groups rather than individual long-lived root credentials.
3. **MFA & Short-Lived Credentials**: Enforce Multi-Factor Authentication and temporary session tokens instead of static access keys.`;
  }

  // 10. Recursion
  if (lower.includes("recursion") || lower.includes("recursive")) {
    return `**Recursion** is when a function solves a problem by calling itself on smaller subproblems until it reaches a stopping condition.

Every valid recursive function requires:
1. **Base Case**: Stops recursion and returns directly (without it, you hit \`RecursionError\` / stack overflow).
2. **Recursive Step**: Reduces the problem toward the base case.

\`\`\`python
def factorial(n: int) -> int:
    if n <= 1:          # Base case
        return 1
    return n * factorial(n - 1)  # Recursive step

print(factorial(5))  # 120
\`\`\`

**Call trace for \`factorial(3)\`:** \`3 * factorial(2)\` -> \`2 * factorial(1)\` -> \`1\` -> unwinds to \`6\`.`;
  }

  // 11. String Reversal
  if (lower.includes("reverse") && lower.includes("string")) {
    return `Here are clean ways to reverse a string:

**Python:**
\`\`\`python
text = "hello"
print(text[::-1])  # "olleh"
\`\`\`

**C (In-place two-pointer swap):**
\`\`\`c
#include <stdio.h>
#include <string.h>

void reverse(char *s) {
    int left = 0, right = strlen(s) - 1;
    while (left < right) {
        char tmp = s[left];
        s[left++] = s[right];
        s[right--] = tmp;
    }
}
\`\`\`
Both run in **$O(n)$ time**; the C two-pointer approach uses **$O(1)$ extra space** in-place.`;
  }

  // 12. Var, Let, Const
  if (lower.includes("let") && (lower.includes("const") || lower.includes("var"))) {
    return `Here is the difference between \`var\`, \`let\`, and \`const\` in JavaScript:

| Keyword | Scope | Reassignable | Redeclarable | Hoisting |
| :--- | :--- | :--- | :--- | :--- |
| **\`const\`** | Block \`{}\` | No | No | TDZ (cannot access before declaration) |
| **\`let\`** | Block \`{}\` | Yes | No | TDZ |
| **\`var\`** | Function | Yes | Yes | Hoisted as \`undefined\` |

Default to \`const\`, use \`let\` only when reassigning, and avoid \`var\`.`;
  }

  // 13. Binary Search
  if (lower.includes("binary search")) {
    return `**Binary Search** finds a target in a **sorted** collection by halving the search interval each step (**$O(\\log n)$ time**, **$O(1)$ iterative space**).

\`\`\`python
def binary_search(arr, target):
    left, right = 0, len(arr) - 1
    while left <= right:
        mid = (left + right) // 2
        if arr[mid] == target:
            return mid
        if arr[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1
\`\`\``;
  }

  // 14. Big O
  if (lower.includes("big o") || lower.includes("time complexity") || lower.includes("space complexity")) {
    return `**Big O Notation** describes how an algorithm's runtime or memory scales as input size $n$ grows:

- **$O(1)$ Constant**: Array index lookup, hash map lookup
- **$O(\\log n)$ Logarithmic**: Binary search
- **$O(n)$ Linear**: Single pass over an array
- **$O(n \\log n)$ Linearithmic**: Merge sort, Heapsort
- **$O(n^2)$ Quadratic**: Nested loops (Bubble/Selection sort)
- **$O(2^n)$ Exponential**: Unmemoized recursive Fibonacci / subsets

What algorithm would you like to analyze?`;
  }

  // 15. SQL JOINs
  if (lower.includes("join") && (lower.includes("sql") || lower.includes("table") || lower.includes("inner") || lower.includes("left"))) {
    return `SQL **JOIN** clauses combine rows from two or more tables using a related key:

- **INNER JOIN**: Only rows matching in both tables.
- **LEFT JOIN**: All rows from the left table + matches from the right (\`NULL\` when unmatched).
- **RIGHT JOIN**: All rows from the right table + matches from the left.
- **FULL OUTER JOIN**: All rows from both tables, filling \`NULL\` where no match exists.

\`\`\`sql
SELECT s.name, c.title
FROM students s
LEFT JOIN courses c ON s.course_id = c.id;
\`\`\``;
  }

  // 16. REST API
  if (lower.includes("what is an api") || lower.includes("rest api") || lower.includes("how does an api work")) {
    return `An **API (Application Programming Interface)** defines a contract for how software components exchange requests and responses. In a **REST API** over HTTP:
- **\`GET\`**: Read resources
- **\`POST\`**: Create a new resource
- **\`PUT\` / \`PATCH\`**: Replace or update a resource
- **\`DELETE\`**: Remove a resource

Payloads typically use **JSON** alongside HTTP status codes (\`200 OK\`, \`201 Created\`, \`400 Bad Request\`, \`401 Unauthorized\`, \`404 Not Found\`).`;
  }

  // 17. Simple Math
  const mathMatch = trimmed.match(/^what\s+is\s+(-?\d+(?:\.\d+)?)\s*([\+\-\*\/])\s*(-?\d+(?:\.\d+)?)\??$/i);
  if (mathMatch) {
    const num1 = parseFloat(mathMatch[1]);
    const op = mathMatch[2];
    const num2 = parseFloat(mathMatch[3]);
    let result: string | number = 0;
    if (op === "+") result = num1 + num2;
    if (op === "-") result = num1 - num2;
    if (op === "*") result = num1 * num2;
    if (op === "/") result = num2 !== 0 ? num1 / num2 : "undefined (division by zero)";

    return `**${num1} ${op} ${num2} = ${result}**`;
  }

  // 18. OOP
  if (lower.includes("oop") || lower.includes("object oriented") || (lower.includes("class") && lower.includes("object"))) {
    return `**Object-Oriented Programming (OOP)** models software around **objects** combining data (attributes) and behavior (methods) across four pillars:
1. **Encapsulation**: Bundling state and methods while protecting internal invariants.
2. **Abstraction**: Exposing clean public interfaces while hiding implementation details.
3. **Inheritance**: Extending a parent class to reuse and specialize behavior.
4. **Polymorphism**: Treating different subclasses uniformly through a shared interface.`;
  }

  return null;
}

function extractComparisonTerms(query: string): [string, string] | null {
  const cleaned = query.replace(/[?!.]+$/g, "").trim();

  // "difference between A and B" / "differences between A & B"
  const betweenMatch = cleaned.match(/(?:differences?\s+between|compare|distinguish\s+between)\s+(.+?)\s+(?:and|&|vs\.?|versus)\s+(.+)/i);
  if (betweenMatch) {
    return [betweenMatch[1].trim(), betweenMatch[2].trim()];
  }

  // "A vs B" / "A versus B"
  const vsMatch = cleaned.match(/^(?:what\s+is\s+)?(.+?)\s+(?:vs\.?|versus)\s+(.+)$/i);
  if (vsMatch) {
    return [vsMatch[1].trim(), vsMatch[2].trim()];
  }

  return null;
}

/**
 * Intelligent grounded question answering engine:
 * 1. Answers using real student enrollment, assessment scores, missed questions, and weak gaps.
 * 2. Matches accurate CS comparisons and technical concepts.
 * 3. Falls back to live open-web factual knowledge (Wikipedia, MDN, Microsoft Learn) — never fake boilerplate.
 */
export async function generateDirectTutorAnswer(rawMessage: string, context?: TutorContext): Promise<string> {
  const trimmed = (rawMessage || "").trim();
  if (!trimmed) {
    return "Hello! I am your AI Study Tutor. Ask me any technical concept, language comparison, or ask me to review your enrolled courses and assessment history.";
  }

  const lower = trimmed.toLowerCase();

  // 1. Real Student Context Coaching (enrolled courses, assessments, mistakes, weak gaps)
  if (context?.studentContext) {
    const contextReply = buildPersonalizedContextResponse(lower, context.studentContext);
    if (contextReply) return contextReply;
  }

  // 2. Built-in Technical Knowledge & Comparisons (e.g., Python vs C, Stack vs Heap, IAM, etc.)
  const builtInReply = matchBuiltInKnowledge(trimmed, lower, context);
  if (builtInReply) return builtInReply;

  // 3. Live Open-Web Factual Lookup for arbitrary comparisons ("difference between A and B")
  const pair = extractComparisonTerms(trimmed);
  if (pair) {
    const [termA, termB] = pair;
    const [infoA, infoB] = await Promise.all([
      lookupConceptFromWeb(termA),
      lookupConceptFromWeb(termB),
    ]);

    if (infoA || infoB) {
      const blocks: string[] = [`Here is a direct comparison between **${termA}** and **${termB}**:`];
      if (infoA) {
        blocks.push(`**${infoA.title}** *(${infoA.source})*\n${infoA.summary}${infoA.url ? `\nReference: ${infoA.url}` : ""}`);
      } else {
        blocks.push(`**${termA}**: Try asking specifically about ${termA} on its own if you want a deeper breakdown.`);
      }
      if (infoB) {
        blocks.push(`**${infoB.title}** *(${infoB.source})*\n${infoB.summary}${infoB.url ? `\nReference: ${infoB.url}` : ""}`);
      } else {
        blocks.push(`**${termB}**: Try asking specifically about ${termB} on its own if you want a deeper breakdown.`);
      }
      blocks.push(`Would you like a code example or a practice quiz question comparing **${termA}** and **${termB}**?`);
      return blocks.join("\n\n");
    }
  }

  // 4. Live Open-Web Factual Lookup for any single technical/academic question
  const webInfo = await lookupConceptFromWeb(trimmed);
  if (webInfo) {
    const courseHint = context?.studentContext?.enrolledCourses?.[0]?.name || context?.domainName;
    return `**${webInfo.title}**\n\n${webInfo.summary}${
      webInfo.url ? `\n\n**Verified Free Reference (${webInfo.source}):** ${webInfo.url}` : ""
    }\n\nWould you like a practical example or a quick practice check on **${webInfo.title}**${
      courseHint ? ` tied to your **${courseHint}** coursework` : ""
    }?`;
  }

  // 5. Honest fallback if query couldn't be matched locally or via live search (never output unrelated fake boilerplate)
  const activeCourses = context?.studentContext?.enrolledCourses?.map((c) => c.name).join(", ");
  return `I couldn't find enough live reference detail to answer **"${trimmed.replace(/[?!.]+$/, "")}"** cleanly while offline/rate-limited.${
    activeCourses ? `\n\nYour active courses are **${activeCourses}**.` : ""
  } Could you rephrase with the specific language, technology, or topic name (for example: *"Explain pointers in C"*, *"Compare Python and C"*, or *"Review my missed assessment questions"*)?`;
}
