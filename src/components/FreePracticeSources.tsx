import React, { useState, useEffect, useMemo } from "react";
import { FreePracticeSource } from "../types";
import { apiFetch } from "../lib/api";
import { toSafeExternalUrl } from "../lib/safeUrl";
import { 
  Globe, 
  ExternalLink, 
  Search, 
  Terminal, 
  Database, 
  Code2, 
  Layers, 
  Star, 
  Check, 
  Copy, 
  PlusCircle, 
  X, 
  CheckCircle2, 
  Laptop,
  Loader2
} from "lucide-react";

interface CategoryStat {
  name: string;
  count: number;
}

export const FreePracticeSources: React.FC = () => {
  const [sources, setSources] = useState<FreePracticeSource[]>([]);
  const [, setCategories] = useState<CategoryStat[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filter and search state
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyInteractive, setOnlyInteractive] = useState<boolean>(false);
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(false);

  // Favorites state persisted in localStorage
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("practice_sources_favorites");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Copied link toast indicator
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add source modal state
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitSuccess, setSubmitSuccess] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [newSource, setNewSource] = useState({
    name: "",
    category: "Algorithms & Data Structures",
    provider: "",
    description: "",
    url: "",
    difficulty: "All Levels" as "Beginner" | "Intermediate" | "Advanced" | "All Levels",
    features: "",
    recommendedTopics: "",
    cost: "100% Free",
    interactive: true,
    requiresAccount: false
  });

  useEffect(() => {
    fetchSources();
  }, []);

  const fetchSources = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sourcesRes, categoriesRes] = await Promise.all([
        apiFetch("/api/v1/free-practice-sources"),
        apiFetch("/api/v1/free-practice-sources/categories")
      ]);

      if (!sourcesRes.ok) throw new Error("Failed to load practice sources");
      const data: FreePracticeSource[] = await sourcesRes.json();
      setSources(data);

      if (categoriesRes.ok) {
        const catData: CategoryStat[] = await categoriesRes.json();
        setCategories(catData);
      }
    } catch (err: any) {
      console.error("Error fetching practice sources:", err);
      setError(err.message || "Failed to load practice sources.");
    } finally {
      setLoading(false);
    }
  };

  const toggleFavorite = (id: string) => {
    setFavorites(prev => {
      const next = prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id];
      try {
        localStorage.setItem("practice_sources_favorites", JSON.stringify(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  const copyUrl = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!newSource.name.trim() || !newSource.url.trim() || !newSource.description.trim()) {
      setFormError("Platform Name, URL, and Description are required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiFetch("/api/v1/free-practice-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newSource,
          features: newSource.features.split(",").map(f => f.trim()).filter(Boolean),
          recommendedTopics: newSource.recommendedTopics.split(",").map(t => t.trim()).filter(Boolean)
        })
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to submit source");
      }

      const createdSource: FreePracticeSource = await res.json();
      setSources(prev => [createdSource, ...prev]);
      setSubmitSuccess(true);
      setTimeout(() => {
        setSubmitSuccess(false);
        setShowAddModal(false);
        setNewSource({
          name: "",
          category: "Algorithms & Data Structures",
          provider: "",
          description: "",
          url: "",
          difficulty: "All Levels",
          features: "",
          recommendedTopics: "",
          cost: "100% Free",
          interactive: true,
          requiresAccount: false
        });
      }, 1000);
    } catch (err: any) {
      setFormError(err.message || "Failed to add source");
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredSources = useMemo(() => {
    return sources.filter(s => {
      if (selectedCategory !== "All" && s.category.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (selectedDifficulty !== "All" && s.difficulty.toLowerCase() !== selectedDifficulty.toLowerCase()) {
        return false;
      }
      if (onlyInteractive && !s.interactive) {
        return false;
      }
      if (onlyFavorites && !favorites.includes(s.id)) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = s.name.toLowerCase().includes(q);
        const matchesDesc = s.description.toLowerCase().includes(q);
        const matchesProvider = s.provider.toLowerCase().includes(q);
        const matchesTopic = s.recommendedTopics.some(t => t.toLowerCase().includes(q));
        const matchesCategory = s.category.toLowerCase().includes(q);
        if (!matchesName && !matchesDesc && !matchesProvider && !matchesTopic && !matchesCategory) {
          return false;
        }
      }
      return true;
    }).sort((a, b) => {
      const aFav = favorites.includes(a.id) ? 1 : 0;
      const bFav = favorites.includes(b.id) ? 1 : 0;
      return bFav - aFav;
    });
  }, [sources, selectedCategory, selectedDifficulty, onlyInteractive, onlyFavorites, searchQuery, favorites]);

  const getCategoryIcon = (category: string, isSelected = false) => {
    const cls = isSelected
      ? "text-white"
      : category === "Algorithms & Data Structures"
        ? "text-[var(--color-secondary-green)]"
        : category === "Databases & SQL"
          ? "text-[var(--color-brass)]"
          : "text-[var(--color-copper)]";

    switch (category) {
      case "Algorithms & Data Structures":
        return <Terminal size={14} className={cls} />;
      case "Web Development":
        return <Code2 size={14} className={cls} />;
      case "Python & Scripting":
        return <Laptop size={14} className={cls} />;
      case "Databases & SQL":
        return <Database size={14} className={cls} />;
      case "System Design & CS Fundamentals":
        return <Layers size={14} className={cls} />;
      default:
        return <Globe size={14} className={cls} />;
    }
  };

  return (
    <div className="space-y-8" id="free-practice-sources-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-4 border-b border-[#2C2C2C] pb-5">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F3EEE6] tracking-tight">
            Curated Practice Hubs & Sandboxes
          </h1>
          <div className="text-xs text-[#A8A29E] flex flex-wrap items-center gap-2 mt-1.5">
            <span className="font-mono font-semibold text-[var(--color-copper)] tabular-nums">
              {sources.length} Open Platforms
            </span>
            <span aria-hidden="true" className="text-[#78716C]">·</span>
            <span>In-browser IDEs, algorithmic challenges, and SQL database playgrounds</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="btn-copper-primary text-xs shrink-0"
        >
          <PlusCircle size={15} />
          <span>Suggest Source</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          {/* Search Input */}
          <div className="relative w-full md:w-80">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#78716C] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search topics (e.g., Python, SQL, Trees)..."
              className="w-full pl-9 pr-8 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A] min-h-[40px]"
              id="search-sources-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#F3EEE6] cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Quick Toggles */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <select
              value={selectedDifficulty}
              onChange={(e) => setSelectedDifficulty(e.target.value)}
              aria-label="Filter by difficulty"
              className="px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs font-medium text-[#F3EEE6] outline-none focus:border-[#C47C4A] cursor-pointer min-h-[40px]"
            >
              <option value="All">All Difficulties</option>
              <option value="Beginner Friendly">Beginner Friendly</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
              <option value="All Levels">All Levels</option>
            </select>

            <button
              type="button"
              onClick={() => setOnlyInteractive(!onlyInteractive)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 border cursor-pointer min-h-[40px] whitespace-nowrap shrink-0 ${
                onlyInteractive
                  ? "bg-[var(--color-copper)] text-white border-[var(--color-copper)]"
                  : "bg-[#222222] border-[#2C2C2C] text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#282828]"
              }`}
            >
              <Terminal size={13} />
              <span>In-Browser IDE</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyFavorites(!onlyFavorites)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 border cursor-pointer min-h-[40px] whitespace-nowrap shrink-0 ${
                onlyFavorites
                  ? "bg-[var(--color-brass-muted)] text-[var(--color-brass)] border-[var(--color-brass-border)]"
                  : "bg-[#222222] border-[#2C2C2C] text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#282828]"
              }`}
            >
              <Star size={13} className={onlyFavorites ? "fill-current" : ""} />
              <span className="tabular-nums">Saved ({favorites.length})</span>
            </button>
          </div>
        </div>

        {/* Category Segmented Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs pt-3 border-t border-[#2C2C2C]">
          <button
            type="button"
            onClick={() => setSelectedCategory("All")}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCategory === "All"
                ? "bg-[var(--color-copper)] text-white"
                : "bg-[#222222] border border-[#2C2C2C] text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#282828]"
            }`}
          >
            All Platforms ({sources.length})
          </button>

          {[
            "Algorithms & Data Structures",
            "Web Development",
            "Python & Scripting",
            "Databases & SQL",
            "System Design & CS Fundamentals"
          ].map(cat => {
            const count = sources.filter(s => s.category.toLowerCase() === cat.toLowerCase()).length;
            const isSelected = selectedCategory.toLowerCase() === cat.toLowerCase();
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? "bg-[var(--color-copper)] text-white"
                    : "bg-[#222222] border border-[#2C2C2C] text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#282828]"
                }`}
              >
                {getCategoryIcon(cat, isSelected)}
                <span>{cat}</span>
                <span className={`text-[11px] font-mono tabular-nums ${isSelected ? "text-white/80" : "text-[#78716C]"}`}>
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="py-20 text-center space-y-3 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
          <Loader2 className="w-8 h-8 text-[var(--color-copper)] animate-spin mx-auto" />
          <p className="text-[#A8A29E] text-xs font-medium">Loading curated practice hubs...</p>
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="p-6 bg-[#1B1B1B] border border-[#D96B6B]/40 rounded-2xl text-center space-y-3 text-xs">
          <p className="text-[#D96B6B] font-semibold">{error}</p>
          <button
            type="button"
            onClick={fetchSources}
            className="btn-copper-primary text-xs"
          >
            Retry Loading
          </button>
        </div>
      )}

      {/* Sources Grid */}
      {!loading && !error && (
        <>
          <div className="flex items-center justify-between text-xs text-[#A8A29E]">
            <span>
              Showing <strong className="text-[#F3EEE6] font-mono font-semibold tabular-nums">{filteredSources.length}</strong> practice platforms
            </span>
            {(searchQuery || selectedCategory !== "All" || selectedDifficulty !== "All" || onlyInteractive || onlyFavorites) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategory("All");
                  setSelectedDifficulty("All");
                  setOnlyInteractive(false);
                  setOnlyFavorites(false);
                }}
                className="text-[var(--color-copper)] hover:underline font-semibold cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>

          {filteredSources.length === 0 ? (
            <div className="p-16 text-center bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-3 text-xs">
              <Search size={24} className="mx-auto text-[#78716C]" />
              <div className="font-semibold text-[#F3EEE6] text-sm">No platforms match your criteria</div>
              <p className="text-[#A8A29E] max-w-sm mx-auto">
                Try searching with broader terms or clearing category filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredSources.map((source) => {
                const isFavorite = favorites.includes(source.id);
                return (
                  <div
                    key={source.id}
                    className={`bg-[#1B1B1B] border rounded-2xl p-5 sm:p-6 flex flex-col justify-between space-y-4 transition-colors ${
                      isFavorite
                        ? "border-[var(--color-brass-border)]"
                        : "border-[#2C2C2C] hover:border-[#383838]"
                    }`}
                    id={`source-card-${source.id}`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="text-[var(--color-copper)] font-semibold">
                            {source.category}
                          </span>
                          <span aria-hidden="true" className="text-[#78716C]">·</span>
                          <span className="text-[#A8A29E]">{source.difficulty}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFavorite(source.id)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            isFavorite
                              ? "text-[var(--color-brass)] bg-[var(--color-brass-muted)]"
                              : "text-[#78716C] hover:text-[var(--color-brass)] hover:bg-[#222222]"
                          }`}
                          title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                          aria-label={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                          id={`star-btn-${source.id}`}
                        >
                          <Star size={16} className={isFavorite ? "fill-current" : ""} />
                        </button>
                      </div>

                      <div>
                        <h3 className="font-semibold text-[#F3EEE6] text-base leading-snug">
                          {toSafeExternalUrl(source.url) ? (
                            <a
                              href={toSafeExternalUrl(source.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-[var(--color-copper)] transition-colors focus:outline-none"
                            >
                              {source.name}
                            </a>
                          ) : (
                            <span>{source.name}</span>
                          )}
                        </h3>
                        <p className="text-xs text-[#78716C] mt-0.5">
                          Maintained by {source.provider}
                        </p>
                      </div>

                      <p className="text-[#A8A29E] text-xs sm:text-[13px] leading-relaxed">
                        {source.description}
                      </p>

                      {/* Features */}
                      {source.features && source.features.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-[#A8A29E]">
                          {source.features.map((feat, idx) => (
                            <span key={idx} className="inline-flex items-center gap-1.5">
                              <CheckCircle2 size={12} className="text-[var(--color-secondary-green)] shrink-0" />
                              <span>{feat}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Bottom Action Footer */}
                    <div className="pt-4 border-t border-[#2C2C2C] flex items-center justify-between gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => copyUrl(source.id, source.url)}
                        className="btn-charcoal-secondary text-xs"
                      >
                        {copiedId === source.id ? (
                          <>
                            <Check size={13} className="text-[var(--color-secondary-green)]" />
                            <span className="text-[var(--color-secondary-green)] font-semibold">Link Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={13} />
                            <span>Copy link</span>
                          </>
                        )}
                      </button>

                      {toSafeExternalUrl(source.url) && (
                        <a
                          href={toSafeExternalUrl(source.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-copper-primary text-xs"
                          id={`launch-btn-${source.id}`}
                        >
                          <span>Open Sandbox</span>
                          <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Suggest Source Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 fade-in overflow-y-auto overscroll-contain">
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-6 sm:p-7 max-w-lg w-full shadow-2xl space-y-5 max-h-[90dvh] overflow-y-auto overscroll-contain my-auto">
            <div className="flex items-center justify-between border-b border-[#2C2C2C] pb-3.5">
              <div>
                <h3 className="font-serif font-semibold text-[#F3EEE6] text-lg">Suggest Free Practice Source</h3>
                <p className="text-xs text-[#A8A29E] mt-0.5">Register an open-access platform or interactive resource</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="text-[#78716C] hover:text-[#F3EEE6] p-1.5 rounded-lg hover:bg-[#222222] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-[#D96B6B]/10 border border-[#D96B6B]/35 text-[#D96B6B] text-xs rounded-xl font-medium">
                {formError}
              </div>
            )}

            {submitSuccess ? (
              <div className="py-8 text-center space-y-2">
                <CheckCircle2 size={32} className="mx-auto text-[var(--color-secondary-green)]" />
                <h4 className="font-semibold text-[#F3EEE6] text-base">Practice Source Added</h4>
                <p className="text-xs text-[#A8A29E]">The platform has been cataloged in the open library.</p>
              </div>
            ) : (
              <form onSubmit={handleAddSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Platform Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., CodeChef or LeetCode"
                    value={newSource.name}
                    onChange={(e) => setNewSource(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Category</label>
                    <select
                      value={newSource.category}
                      onChange={(e) => setNewSource(prev => ({ ...prev, category: e.target.value }))}
                      className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A] cursor-pointer"
                    >
                      <option value="Algorithms & Data Structures">Algorithms & Data Structures</option>
                      <option value="Web Development">Web Development</option>
                      <option value="Python & Scripting">Python & Scripting</option>
                      <option value="Databases & SQL">Databases & SQL</option>
                      <option value="System Design & CS Fundamentals">System Design & CS Fundamentals</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Difficulty</label>
                    <select
                      value={newSource.difficulty}
                      onChange={(e) => setNewSource(prev => ({ ...prev, difficulty: e.target.value as any }))}
                      className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A] cursor-pointer"
                    >
                      <option value="All Levels">All Levels</option>
                      <option value="Beginner">Beginner Friendly</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Platform URL *</label>
                  <input
                    type="url"
                    required
                    placeholder="https://example.com"
                    value={newSource.url}
                    onChange={(e) => setNewSource(prev => ({ ...prev, url: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Organization / Provider</label>
                  <input
                    type="text"
                    placeholder="e.g., freeCodeCamp Foundation"
                    value={newSource.provider}
                    onChange={(e) => setNewSource(prev => ({ ...prev, provider: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Description *</label>
                  <textarea
                    rows={2}
                    required
                    placeholder="Brief summary of practice features and problem types..."
                    value={newSource.description}
                    onChange={(e) => setNewSource(prev => ({ ...prev, description: e.target.value }))}
                    className="w-full p-3 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#A8A29E] mb-1.5">Key Features (comma-separated)</label>
                  <input
                    type="text"
                    placeholder="e.g., In-browser Python IDE, Test Cases, Solution Videos"
                    value={newSource.features}
                    onChange={(e) => setNewSource(prev => ({ ...prev, features: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder:text-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[#2C2C2C]">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="btn-charcoal-secondary text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-copper-primary text-xs disabled:opacity-50"
                  >
                    {isSubmitting ? <Loader2 size={13} className="animate-spin" /> : null}
                    <span>Submit Source</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

