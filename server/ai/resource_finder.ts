import { GoogleGenAI } from "@google/genai";
import { db } from "../db";
import { LearningResource } from "../../src/types";

export interface DiscoveredLearningResource {
  title: string;
  url: string;
  description: string;
  source: string;
  resourceType: LearningResource["resourceType"];
  topicName: string;
}

const BLOCKED_PLACEHOLDER_PATTERNS = [
  /example\.com/i,
  /localhost/i,
  /127\.0\.0\.1/i,
  /github\.com\/topics\//i,
];

function isValidPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return false;
    return !BLOCKED_PLACEHOLDER_PATTERNS.some((re) => re.test(rawUrl));
  } catch {
    return false;
  }
}

function extractDomainLabel(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, "");
    return host;
  } catch {
    return "Web Resource";
  }
}

function inferResourceType(
  rawType: string | undefined,
  url: string,
  title: string
): LearningResource["resourceType"] {
  const combined = `${rawType || ""} ${url} ${title}`.toLowerCase();
  if (combined.includes("youtube.com") || combined.includes("youtu.be") || combined.includes("video")) {
    return "video";
  }
  if (
    combined.includes("docs.") ||
    combined.includes("/docs") ||
    combined.includes("documentation") ||
    combined.includes("developer.mozilla") ||
    combined.includes("learn.microsoft.com/en-us/docs") ||
    combined.includes("docs.aws") ||
    combined.includes("cloud.google.com/docs") ||
    combined.includes("docs.python.org")
  ) {
    return "documentation";
  }
  if (
    combined.includes("tutorial") ||
    combined.includes("training") ||
    combined.includes("freecodecamp") ||
    combined.includes("w3schools") ||
    combined.includes("course") ||
    combined.includes("lab") ||
    combined.includes("interactive") ||
    combined.includes("guide")
  ) {
    return "tutorial";
  }
  return "article";
}

function pickBestTopic(
  candidateText: string,
  topics: string[],
  fallbackTopic: string
): string {
  if (topics.length === 0) return fallbackTopic;
  const hay = candidateText.toLowerCase();

  let bestTopic = topics[0];
  let bestScore = -1;

  for (const topic of topics) {
    const words = topic
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2);
    let score = 0;
    if (hay.includes(topic.toLowerCase())) score += 10;
    for (const w of words) {
      if (hay.includes(w)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }

  return bestScore > 0 ? bestTopic : fallbackTopic;
}

function extractUrlCitations(interaction: any): Array<{ url: string; title?: string }> {
  const citations: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();

  const pushCitation = (url?: string, title?: string) => {
    const trimmed = String(url || "").trim();
    if (!trimmed || seen.has(trimmed) || !isValidPublicHttpUrl(trimmed)) return;
    seen.add(trimmed);
    citations.push({ url: trimmed, title: title ? String(title).trim() : undefined });
  };

  if (Array.isArray(interaction?.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === "text" && Array.isArray(block.annotations)) {
            for (const ann of block.annotations) {
              if (ann?.type === "url_citation" && ann?.url) {
                pushCitation(ann.url, ann.title);
              }
            }
          }
        }
      }
    }
  }

  if (Array.isArray(interaction?.outputs)) {
    for (const out of interaction.outputs) {
      if (Array.isArray(out?.annotations)) {
        for (const ann of out.annotations) {
          if (ann?.type === "url_citation" && ann?.url) {
            pushCitation(ann.url, ann.title);
          }
        }
      }
    }
  }

  return citations;
}

function parseJsonResourcesFromText(rawText: string): Array<{
  title?: string;
  url?: string;
  description?: string;
  source?: string;
  resourceType?: string;
  topicName?: string;
}> {
  if (!rawText) return [];
  const clean = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const tryParse = (candidate: string) => {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.resources)) return parsed.resources;
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(clean);
  if (direct) return direct;

  const jsonMatch = clean.match(/\{[\s\S]*"resources"[\s\S]*\}|\[[\s\S]*\]/);
  if (jsonMatch) {
    const extracted = tryParse(jsonMatch[0]);
    if (extracted) return extracted;
  }

  return [];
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

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchLiveInternetApis(
  courseName: string,
  topics: string[],
  maxResources: number
): Promise<DiscoveredLearningResource[]> {
  const searchQueries = topics.length > 0 ? topics.slice(0, 5) : [courseName];
  const collected: DiscoveredLearningResource[] = [];
  const seenUrls = new Set<string>();

  const pushUnique = (item: DiscoveredLearningResource) => {
    const cleanUrl = item.url.trim();
    if (!isValidPublicHttpUrl(cleanUrl) || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    collected.push(item);
  };

  await Promise.all(
    searchQueries.map(async (topic) => {
      const combinedQuery = topic.toLowerCase().includes(courseName.toLowerCase())
        ? topic
        : `${courseName} ${topic}`;

      const tagSlug = topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 24);

      const [msData, mdnData, ghData, devData, wikiData] = await Promise.all([
        fetchJsonWithTimeout(
          `https://learn.microsoft.com/api/search?search=${encodeURIComponent(combinedQuery)}&locale=en-us&$top=3`
        ),
        fetchJsonWithTimeout(
          `https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(topic)}&locale=en-US`
        ),
        fetchJsonWithTimeout(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(
            `${topic} tutorial OR guide OR course`
          )}&sort=stars&per_page=2`,
          { headers: { "User-Agent": "GrowthMasteryApp" } }
        ),
        tagSlug
          ? fetchJsonWithTimeout(
              `https://dev.to/api/articles?per_page=2&tag=${encodeURIComponent(tagSlug)}`
            )
          : Promise.resolve(null),
        fetchJsonWithTimeout(
          `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
            topic
          )}&limit=2&namespace=0&format=json`
        ),
      ]);

      // 1. Microsoft Learn official free training & documentation
      if (msData && Array.isArray(msData.results)) {
        for (const r of msData.results.slice(0, 2)) {
          if (r?.url && r?.title) {
            pushUnique({
              title: stripHtml(r.title),
              url: String(r.url),
              description:
                stripHtml(r.description || "") ||
                `Official Microsoft Learn free module and documentation covering ${topic}.`,
              source: "Microsoft Learn",
              resourceType: inferResourceType(r.category || "tutorial", r.url, r.title),
              topicName: topic,
            });
          }
        }
      }

      // 2. MDN Web Docs (relevant when query matches web/programming/HTTP/security topics)
      const isWebOrCore = /html|css|js|javascript|typescript|react|web|http|api|dom|security|cors|json|browser|node|frontend|backend/i.test(
        combinedQuery
      );
      if (isWebOrCore && mdnData && Array.isArray(mdnData.documents)) {
        for (const doc of mdnData.documents.slice(0, 2)) {
          if (doc?.mdn_url && doc?.title) {
            const fullUrl = `https://developer.mozilla.org${doc.mdn_url}`;
            pushUnique({
              title: stripHtml(doc.title),
              url: fullUrl,
              description:
                stripHtml(doc.summary || "") ||
                `Official MDN Web Docs reference and guide for ${topic}.`,
              source: "MDN Web Docs",
              resourceType: "documentation",
              topicName: topic,
            });
          }
        }
      }

      // 3. GitHub Open-Source Study Guides & Courses
      if (ghData && Array.isArray(ghData.items)) {
        for (const repo of ghData.items.slice(0, 2)) {
          if (repo?.html_url && repo?.full_name) {
            pushUnique({
              title: `${repo.full_name} (Open-Source Guide)`,
              url: String(repo.html_url),
              description:
                stripHtml(repo.description || "") ||
                `Open-source curriculum repository and examples for ${topic} (${repo.stargazers_count || 0} stars).`,
              source: "GitHub",
              resourceType: "tutorial",
              topicName: topic,
            });
          }
        }
      }

      // 4. Dev.to Free Community Tutorials
      if (Array.isArray(devData)) {
        for (const art of devData.slice(0, 1)) {
          if (art?.url && art?.title) {
            pushUnique({
              title: stripHtml(art.title),
              url: String(art.url),
              description:
                stripHtml(art.description || "") ||
                `Free practical developer article covering ${topic}.`,
              source: "DEV Community",
              resourceType: "article",
              topicName: topic,
            });
          }
        }
      }

      // 5. Wikipedia Verified Concept Reference
      if (Array.isArray(wikiData) && Array.isArray(wikiData[1]) && Array.isArray(wikiData[3])) {
        const title = wikiData[1][0];
        const url = wikiData[3][0];
        const desc = Array.isArray(wikiData[2]) ? wikiData[2][0] : "";
        if (title && url) {
          pushUnique({
            title: `${stripHtml(title)} — Reference Overview`,
            url: String(url),
            description:
              stripHtml(desc) || `Encyclopedic reference covering key definitions and background for ${topic}.`,
            source: "Wikipedia",
            resourceType: "article",
            topicName: topic,
          });
        }
      }
    })
  );

  // Interleave across topics so every topic gets fair representation within maxResources
  const byTopic = new Map<string, DiscoveredLearningResource[]>();
  for (const item of collected) {
    const arr = byTopic.get(item.topicName) || [];
    arr.push(item);
    byTopic.set(item.topicName, arr);
  }

  const balanced: DiscoveredLearningResource[] = [];
  let round = 0;
  while (balanced.length < maxResources) {
    let addedInRound = false;
    for (const topic of searchQueries) {
      const bucket = byTopic.get(topic);
      if (bucket && bucket[round]) {
        balanced.push(bucket[round]);
        addedInRound = true;
        if (balanced.length >= maxResources) break;
      }
    }
    if (!addedInRound) break;
    round++;
  }

  return balanced;
}

export class ResourceFinderService {
  static async findFreeResources(params: {
    courseName: string;
    description?: string;
    topics?: string[];
    maxResources?: number;
    userId?: string;
  }): Promise<{
    resources: DiscoveredLearningResource[];
    citationsCount: number;
    metadata: {
      provider: string;
      model: string;
      latencyMs: number;
      timestamp: string;
    };
  }> {
    const topics = (params.topics || []).map((t) => t.trim()).filter(Boolean);
    const maxResources = Math.min(
      Math.max(params.maxResources || Math.max(topics.length * 2, 6), 4),
      12
    );
    const fallbackTopic = topics[0] || params.courseName;
    const start = Date.now();
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    // 1. Primary path: Gemini with Google Search Grounding
    if (apiKey && apiKey !== "MY_GEMINI_API_KEY") {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: 18000,
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const model = "gemini-helium";
      const prompt = [
        `Search the internet for ${maxResources} high-quality, 100% FREE online learning resources for students studying this course:`,
        `Course Title: "${params.courseName}"`,
        params.description?.trim() ? `Course Description: ${params.description.trim()}` : "",
        topics.length > 0
          ? `Key Topics to Cover:\n${topics.map((t, i) => `${i + 1}. ${t}`).join("\n")}`
          : "",
        ``,
        `Selection rules:`,
        `- Prioritize official documentation (AWS Docs, Google Cloud Docs, Microsoft Learn, Python Docs, MDN, Kubernetes Docs, etc.), free interactive tutorials (freeCodeCamp, W3Schools, Khan Academy, GeeksforGeeks), open university guides, and free YouTube courses.`,
        `- Only include completely free-to-access resources (no paywalled courses or login-walled sites).`,
        `- Every resource MUST have a real, live URL found from Google Search.`,
        `- Distribute the resources so each major topic in the course has at least one practical free resource.`,
        ``,
        `Return your findings as raw JSON with this shape:`,
        `{`,
        `  "resources": [`,
        `    {`,
        `      "topicName": "Matching topic from the list",`,
        `      "title": "Exact resource title",`,
        `      "url": "https://...",`,
        `      "source": "Provider or platform name (e.g. AWS Documentation, freeCodeCamp, MDN)",`,
        `      "resourceType": "documentation | tutorial | article | video",`,
        `      "description": "1-2 concise sentences explaining what the student will learn from this free resource."`,
        `    }`,
        `  ]`,
        `}`,
      ]
        .filter(Boolean)
        .join("\n");

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const interactionPromise = ai.interactions.create({
          model,
          system_instruction:
            "You are an expert technical librarian and curriculum researcher. Use Google Search to locate real, verified, free-to-access online tutorials, official documentation, and educational guides for the user's course topics. Never fabricate URLs.",
          input: prompt,
          tools: [{ type: "google_search" }],
          store: false,
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Gemini resource search timed out after 18000ms")), 18000);
        });
        const interaction = await Promise.race([interactionPromise, timeoutPromise]);

        const groundedCitations = extractUrlCitations(interaction);
        const parsedEntries = parseJsonResourcesFromText(interaction.output_text || "");
        const results: DiscoveredLearningResource[] = [];
        const seenUrls = new Set<string>();

        const addResource = (entry: {
          title?: string;
          url: string;
          description?: string;
          source?: string;
          resourceType?: string;
          topicName?: string;
        }) => {
          const cleanUrl = entry.url.trim();
          if (!isValidPublicHttpUrl(cleanUrl) || seenUrls.has(cleanUrl)) return;
          seenUrls.add(cleanUrl);

          const title =
            String(entry.title || "").trim() ||
            `${params.courseName} — ${extractDomainLabel(cleanUrl)}`;
          const matchedTopic =
            entry.topicName &&
            topics.some((t) => t.toLowerCase() === entry.topicName!.trim().toLowerCase())
              ? topics.find((t) => t.toLowerCase() === entry.topicName!.trim().toLowerCase())!
              : pickBestTopic(
                  `${title} ${entry.description || ""} ${cleanUrl}`,
                  topics,
                  fallbackTopic
                );

          results.push({
            title,
            url: cleanUrl,
            description:
              String(entry.description || "").trim() ||
              `Free online ${matchedTopic} learning resource from ${extractDomainLabel(cleanUrl)}.`,
            source: String(entry.source || "").trim() || extractDomainLabel(cleanUrl),
            resourceType: inferResourceType(entry.resourceType, cleanUrl, title),
            topicName: matchedTopic,
          });
        };

        for (const cit of groundedCitations) {
          const matchedJson = parsedEntries.find((item) => {
            if (!item?.url) return false;
            const itemUrl = String(item.url).trim();
            return (
              itemUrl === cit.url || itemUrl.includes(cit.url) || cit.url.includes(itemUrl)
            );
          });

          addResource({
            url: cit.url,
            title:
              matchedJson?.title ||
              cit.title ||
              `${fallbackTopic} (${extractDomainLabel(cit.url)})`,
            description: matchedJson?.description,
            source: matchedJson?.source || extractDomainLabel(cit.url),
            resourceType: matchedJson?.resourceType,
            topicName: matchedJson?.topicName,
          });
        }

        for (const item of parsedEntries) {
          if (results.length >= maxResources) break;
          if (!item?.url || /vertexaisearch\.cloud\.google\.com/i.test(item.url)) continue;
          addResource({
            url: String(item.url),
            title: item.title,
            description: item.description,
            source: item.source,
            resourceType: item.resourceType,
            topicName: item.topicName,
          });
        }

        if (results.length > 0) {
          const latencyMs = Date.now() - start;
          db.addAIGenerationLog({
            studentId: params.userId,
            operation: "RECOMMENDATION_GENERATION",
            provider: "gemini-google-search",
            model,
            status: "success",
            latencyMs,
          });

          return {
            resources: results.slice(0, maxResources),
            citationsCount: groundedCitations.length,
            metadata: {
              provider: "gemini-google-search",
              model,
              latencyMs,
              timestamp: new Date().toISOString(),
            },
          };
        }
      } catch (geminiErr: any) {
        console.warn(
          "Gemini Google Search grounding unavailable, switching to live public web search APIs:",
          geminiErr?.message || geminiErr
        );
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // 2. Fallback: Live Open-Web Search APIs (Microsoft Learn, MDN, GitHub, DEV, Wikipedia)
    const liveWebResources = await searchLiveInternetApis(
      params.courseName,
      topics,
      maxResources
    );
    const latencyMs = Date.now() - start;

    db.addAIGenerationLog({
      studentId: params.userId,
      operation: "RECOMMENDATION_GENERATION",
      provider: "live-web-search",
      model: "mslearn-mdn-github-dev-wiki",
      status: liveWebResources.length > 0 ? "success" : "failed",
      latencyMs,
    });

    if (liveWebResources.length === 0) {
      throw new Error("Could not find free online resources for these topics right now.");
    }

    return {
      resources: liveWebResources,
      citationsCount: liveWebResources.length,
      metadata: {
        provider: "live-web-search",
        model: "mslearn-mdn-github-dev-wiki",
        latencyMs,
        timestamp: new Date().toISOString(),
      },
    };
  }
}
