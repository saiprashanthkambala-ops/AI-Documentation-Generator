/**
 * Documentation workspace — persistent chat, revision history, undo/redo, and export.
 */

let currentProjectId = null;
let currentMarkdown = "";
let workspaceState = null;
let viewingRevisionId = null;
let revisionModal = null;
let infoModal = null;
let docEditingTimeout = null;
let isChatSubmitting = false;

const COLOR_NAMES_MAP = {
    "blue": "#2563eb",
    "dark blue": "#1e3a8a",
    "navy": "#1e3a8a",
    "navy blue": "#1e3a8a",
    "light blue": "#0284c7",
    "sky blue": "#0284c7",
    "cyan": "#0891b2",
    "teal": "#0f766e",
    "green": "#16a34a",
    "dark green": "#15803d",
    "emerald": "#059669",
    "purple": "#7c3aed",
    "violet": "#7c3aed",
    "red": "#dc2626",
    "dark red": "#991b1b",
    "crimson": "#991b1b",
    "orange": "#ea580c",
    "amber": "#d97706",
    "gray": "#4b5563",
    "grey": "#4b5563",
    "dark gray": "#1f2937",
    "dark grey": "#1f2937",
    "black": "#0f172a",
    "white": "#ffffff"
};

const THEME_PRESET_MAP = {
    "light_blue": {
        primary: "#0284c7",
        secondary: "#0369a1",
        accent: "#38bdf8",
        text: "#0f172a",
        muted: "#475569",
        surface: "#f0f9ff",
        surface_alt: "#e0f2fe",
        border: "#bae6fd",
        code_bg: "#0f172a",
        code_text: "#e2e8f0",
        heading_color: "#0369a1",
        theme_mode: "light_blue"
    },
    "dark": {
        primary: "#60a5fa",
        secondary: "#93c5fd",
        accent: "#38bdf8",
        text: "#f1f5f9",
        muted: "#94a3b8",
        surface: "#0f172a",
        surface_alt: "#1e293b",
        border: "#334155",
        code_bg: "#020617",
        code_text: "#e2e8f0",
        heading_color: "#93c5fd",
        theme_mode: "dark"
    },
    "corporate": {
        primary: "#1e3a8a",
        secondary: "#1e40af",
        accent: "#3b82f6",
        text: "#1e293b",
        muted: "#64748b",
        surface: "#ffffff",
        surface_alt: "#f8fafc",
        border: "#cbd5e1",
        code_bg: "#0f172a",
        code_text: "#f1f5f9",
        heading_color: "#1e3a8a",
        theme_mode: "corporate"
    },
    "emerald": {
        primary: "#059669",
        secondary: "#047857",
        accent: "#10b981",
        text: "#064e3b",
        muted: "#374151",
        surface: "#f0fdf4",
        surface_alt: "#dcfce7",
        border: "#bbf7d0",
        code_bg: "#0f172a",
        code_text: "#e2e8f0",
        heading_color: "#065f46",
        theme_mode: "emerald"
    }
};

let lenisInstance = null;
let gsapSparkleTimeline = null;

function initLenisScroll() {
    if (typeof Lenis !== "undefined") {
        try {
            lenisInstance = new Lenis({
                duration: 1.0,
                easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                orientation: "vertical",
                gestureOrientation: "vertical",
                smoothWheel: true,
                wheelMultiplier: 1.0,
                touchMultiplier: 2.0,
            });

            function raf(time) {
                if (lenisInstance) {
                    lenisInstance.raf(time);
                }
                requestAnimationFrame(raf);
            }
            requestAnimationFrame(raf);
        } catch (e) {
            console.warn("Lenis initialization skipped:", e);
        }
    }
}

document.addEventListener("DOMContentLoaded", () => {
    initLenisScroll();
    checkGeminiStatus();
    currentProjectId = getQueryParam("id");
    revisionModal = new bootstrap.Modal(document.getElementById("revisionPreviewModal"));
    infoModal = new bootstrap.Modal(document.getElementById("infoModal"));

    document.getElementById("undoBtn")?.addEventListener("click", undoChange);
    document.getElementById("redoBtn")?.addEventListener("click", redoChange);
    document.getElementById("downloadPdfBtn")?.addEventListener("click", () => downloadDoc("pdf", "downloadPdfBtn"));
    document.getElementById("downloadJpgBtn")?.addEventListener("click", () => downloadDoc("jpg", "downloadJpgBtn"));
    document.getElementById("regenerateBtn")?.addEventListener("click", regenerateDoc);
    document.getElementById("copyBtn")?.addEventListener("click", copyDoc);
    document.getElementById("sendChatBtn")?.addEventListener("click", sendChat);

    document.getElementById("chatInput")?.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendChat();
        }
    });

    if (currentProjectId) loadDocumentation(currentProjectId);
});

async function loadDocumentation(projectId) {
    try {
        const project = await apiRequest("/api/projects/" + projectId);
        currentProjectId = projectId;
        document.getElementById("docTitle").textContent = project.name;
        document.getElementById("docMeta").textContent = "Uploaded " + formatDate(project.upload_date) + " · " + project.file_count + " source files · " + project.status;

        if (!project.generated_documentation) {
            document.getElementById("noDoc").innerHTML =
                '<i class="bi bi-hourglass-split" style="font-size:3rem;opacity:0.4;"></i>' +
                '<h4 class="mt-3">Documentation not generated yet</h4>' +
                '<p>Project "<strong>' + escapeHtml(project.name) + '</strong>" is ready.</p>' +
                '<button class="btn btn-primary btn-lg" onclick="generateNow(' + projectId + ')">' +
                '<i class="bi bi-stars"></i> Generate Full Documentation</button>';
            return;
        }

        await loadWorkspace();
    } catch (err) {
        showToast(err.message, "error");
    }
}

async function loadWorkspace() {
    const workspace = await apiRequest("/api/projects/" + currentProjectId + "/workspace");
    workspaceState = workspace;
    viewingRevisionId = workspace.current_revision_id;
    currentMarkdown = workspace.current_documentation;

    document.getElementById("noDoc").classList.add("d-none");
    document.getElementById("docView").classList.remove("d-none");
    document.getElementById("docActions").style.display = "flex";

    renderDocumentation(currentMarkdown);
    renderRevisionHistory(workspace.revisions);
    renderChatMessages(workspace.messages);
    renderExportLibrary(workspace);
    updateRevisionButtons(workspace);
}

/**
 * Centralized Document Preview Transition Controller
 * Lifecycle: IDLE -> TRANSITION_START -> LOADING_OR_EDITING -> CONTENT_READY -> TRANSITION_COMPLETE -> IDLE
 */
const DocTransitionController = {
    state: "IDLE",
    currentRequestId: 0,
    activeTimeout: null,

    DURATIONS: {
        AI_EDIT: 2400,          // ~2.4s (within 2–3 seconds required for normal editing)
        REVISION_SWITCH: 600,   // ~600ms (within 400–700ms required for revision switching)
        THEME_CHANGE: 2200,     // ~2.2s (AI recommended formatting/theme changes)
        RESTORE: 1800,          // ~1.8s
        MAX_SAFE_TIMEOUT: 15000 // Guarantee transition never gets permanently stuck
    },

    /**
     * Start the blur transition immediately
     * @param {string} mode - "ai-edit" | "revision-switch"
     * @param {string} label - Display message
     */
    startTransition(mode = "ai-edit", label = "Updating documentation...") {
        this.currentRequestId++;
        const reqId = this.currentRequestId;
        this.state = "TRANSITION_START";

        if (this.activeTimeout) {
            clearTimeout(this.activeTimeout);
            this.activeTimeout = null;
        }

        const overlay = document.getElementById("docEditingOverlay");
        const wrapper = document.getElementById("docContentWrapper");
        const docContent = document.getElementById("docContent");
        const labelEl = document.getElementById("docEditingLabel");
        const revIndicatorText = document.getElementById("docRevisionIndicatorText");

        // 1. Set text labels
        if (labelEl) labelEl.textContent = label;
        if (revIndicatorText) revIndicatorText.textContent = label;

        // 2. Configure visual mode (AI Edit vs. Revision Switch)
        if (overlay) {
            overlay.classList.remove("mode-ai-edit", "mode-revision-switch");
            if (mode === "revision-switch") {
                overlay.classList.add("mode-revision-switch");
            } else {
                overlay.classList.add("mode-ai-edit");
            }
        }

        // 3. Immediately blur document preview and show frosted overlay
        if (wrapper) {
            wrapper.classList.add("editing", "transitioning");
        }
        if (docContent) {
            docContent.classList.add("preview-blur");
        }
        if (overlay) {
            overlay.classList.add("active");
        }

        // 4. GSAP entrance animations if loaded
        if (window.gsap) {
            try {
                if (overlay) {
                    gsap.to(overlay, { opacity: 1, duration: 0.28, ease: "power2.out" });
                }
                const scene = document.querySelector(".doc-editing-sparkle-scene");
                if (scene) {
                    gsap.fromTo(scene, 
                        { scale: 0.88, opacity: 0 }, 
                        { scale: 1, opacity: 1, duration: 0.35, ease: "back.out(1.6)" }
                    );
                }

                if (mode === "ai-edit") {
                    startGsapSparkles();
                }
            } catch (e) {
                console.warn("GSAP transition start fallback:", e);
            }
        }

        // 5. Safety timeout: guarantees overlay can never be permanently stuck blurred
        this.activeTimeout = setTimeout(() => {
            if (this.currentRequestId === reqId && this.state !== "IDLE") {
                console.warn("DocTransition safety timeout fired.");
                this.endTransition(reqId);
            }
        }, this.DURATIONS.MAX_SAFE_TIMEOUT);

        this.state = "LOADING_OR_EDITING";
        return reqId;
    },

    /**
     * Completes the transition after ensuring minimum visual duration
     * and renders the document while still blurred before smoothly lifting the blur.
     */
    async completeTransition(reqId, startTime, minDurationMs, renderFn) {
        if (reqId !== this.currentRequestId) return false;

        this.state = "CONTENT_READY";

        // Calculate remaining minimum display time
        const elapsed = performance.now() - startTime;
        const remaining = Math.max(0, minDurationMs - elapsed);
        if (remaining > 0) {
            await new Promise(resolve => setTimeout(resolve, remaining));
        }

        if (reqId !== this.currentRequestId) return false;

        // Render the new document into #docContent while still blurred
        if (typeof renderFn === "function") {
            try {
                renderFn();
            } catch (err) {
                console.error("Error executing renderFn in transition:", err);
            }
        }

        // Lift blur smoothly and reveal the new document
        await this.endTransition(reqId);
        return true;
    },

    /**
     * Smoothly lifts the blur and hides the overlay
     */
    async endTransition(reqId) {
        if (reqId && reqId !== this.currentRequestId) return;

        this.state = "TRANSITION_COMPLETE";

        if (this.activeTimeout) {
            clearTimeout(this.activeTimeout);
            this.activeTimeout = null;
        }

        const overlay = document.getElementById("docEditingOverlay");
        const wrapper = document.getElementById("docContentWrapper");
        const docContent = document.getElementById("docContent");

        const cleanup = () => {
            if (wrapper) wrapper.classList.remove("editing", "transitioning");
            if (docContent) docContent.classList.remove("preview-blur");
            if (overlay) {
                overlay.classList.remove("active", "mode-ai-edit", "mode-revision-switch");
            }
            this.state = "IDLE";
        };

        if (window.gsap && overlay && overlay.classList.contains("active")) {
            await new Promise(resolve => {
                gsap.to(overlay, {
                    opacity: 0,
                    duration: 0.32,
                    ease: "power2.inOut",
                    onComplete: () => {
                        cleanup();
                        resolve();
                    }
                });
            });
        } else {
            cleanup();
        }
    },

    /**
     * Executes a full managed transition with lifecycle, minimum duration,
     * race-condition handling, and error rollback.
     */
    async run({ mode, label, minDuration, task, onRender, onRollback }) {
        const reqId = this.startTransition(mode, label);
        const startTime = performance.now();
        const duration = minDuration || (mode === "revision-switch" ? this.DURATIONS.REVISION_SWITCH : this.DURATIONS.AI_EDIT);

        try {
            const result = await task(reqId);
            if (reqId !== this.currentRequestId) {
                return null;
            }

            await this.completeTransition(reqId, startTime, duration, () => {
                if (typeof onRender === "function") {
                    onRender(result);
                }
            });

            return result;
        } catch (err) {
            if (reqId === this.currentRequestId) {
                if (typeof onRollback === "function") {
                    try { onRollback(err); } catch (_) {}
                }
                await this.endTransition(reqId);
            }
            throw err;
        }
    }
};

function startGsapSparkles() {
    if (!window.gsap) return;
    const largeSpark = document.querySelector(".doc-sparkle-large");
    const orbitTrack = document.querySelector(".doc-sparkle-orbit-track");
    const smallSpark = document.querySelector(".doc-sparkle-small");

    if (!gsapSparkleTimeline) {
        gsapSparkleTimeline = gsap.timeline({ repeat: -1 });
        if (largeSpark) {
            gsap.to(largeSpark, {
                rotation: "+=360",
                duration: 3.2,
                ease: "none",
                repeat: -1,
                transformOrigin: "50% 50%"
            });
            gsap.to(largeSpark, {
                scale: 1.12,
                duration: 1.4,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true
            });
        }
        if (orbitTrack) {
            gsap.to(orbitTrack, {
                rotation: "+=360",
                duration: 2.2,
                ease: "none",
                repeat: -1,
                transformOrigin: "50% 50%"
            });
        }
        if (smallSpark) {
            gsap.to(smallSpark, {
                scale: 1.25,
                opacity: 1,
                duration: 0.9,
                ease: "sine.inOut",
                repeat: -1,
                yoyo: true
            });
        }
    }
}

function showDocEditingAnimation(label = "Updating documentation...", mode = "ai-edit") {
    return DocTransitionController.startTransition(mode, label);
}

function hideDocEditingAnimation() {
    return DocTransitionController.endTransition(DocTransitionController.currentRequestId);
}

function resolveFontFamily(fontStr) {
    if (!fontStr || typeof fontStr !== "string") return "Arial, Helvetica, sans-serif";
    const clean = fontStr.trim().toLowerCase().replace(/['"]/g, "");
    if (clean === "century" || clean === "century gothic") {
        return "'Century Gothic', Century, 'Century Schoolbook', sans-serif";
    }
    if (clean === "arial" || clean === "helvetica" || clean === "sans-serif" || clean === "sans") {
        return "Arial, Helvetica, sans-serif";
    }
    if (clean === "inter") {
        return "'Inter', Arial, Helvetica, sans-serif";
    }
    if (clean === "times" || clean === "times new roman" || clean === "serif") {
        return "'Times New Roman', Georgia, serif";
    }
    if (clean === "georgia") {
        return "Georgia, serif";
    }
    if (clean === "courier" || clean === "monospace" || clean === "mono") {
        return "'Courier New', SFMono-Regular, Consolas, monospace";
    }
    return fontStr;
}

function resolveColor(val) {
    if (!val || typeof val !== "string") return null;
    const clean = val.trim().toLowerCase();
    if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
    if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
        return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
    }
    if (COLOR_NAMES_MAP[clean]) return COLOR_NAMES_MAP[clean];
    return null;
}

function extractThemeFromMarkdown(markdown) {
    const defaults = {
        primary: "#4f46e5",
        secondary: "#3730a3",
        accent: "#7c3aed",
        text: "#243447",
        muted: "#64748b",
        surface: "#f8fafc",
        surface_alt: "#eef2ff",
        border: "#d8e0ea",
        code_bg: "#101827",
        code_text: "#e2e8f0",
        font_family: "Arial, Helvetica, sans-serif",
        heading_font: "Arial, Helvetica, sans-serif",
        heading_color: "#243447",
        font_size: "0.98rem",
        heading_size: "normal",
        paragraph_spacing: "1rem",
        theme_mode: "light"
    };

    let theme = { ...defaults };
    const match = String(markdown || "").match(/<!--\s*DOC_THEME:\s*(\{[\s\S]*?\})\s*-->/);
    if (match) {
        try {
            const candidate = JSON.parse(match[1]);
            const mode = String(candidate.theme_mode || candidate.theme || "").toLowerCase().trim();
            if (THEME_PRESET_MAP[mode]) {
                Object.assign(theme, THEME_PRESET_MAP[mode]);
            }
            for (const [key, value] of Object.entries(candidate)) {
                if (typeof value === "string" && value.trim()) {
                    let val = value.trim();
                    if (key === "font_family" || key === "heading_font") {
                        val = resolveFontFamily(val);
                        theme[key] = val;
                    } else if (key.includes("color") || ["primary", "secondary", "accent", "text", "muted", "surface", "surface_alt", "border", "code_bg", "code_text"].includes(key)) {
                        const parsedColor = resolveColor(val);
                        if (parsedColor) theme[key] = parsedColor;
                    } else {
                        theme[key] = val;
                    }
                }
            }
            if (!candidate.heading_color && candidate.primary) {
                const pColor = resolveColor(candidate.primary);
                if (pColor) theme.heading_color = pColor;
            }
        } catch (_) {}
    }
    return theme;
}

function renderDocumentation(markdown) {
    currentMarkdown = markdown;
    const words = countWords(markdown);
    const sections = (markdown.match(/^## /gm) || []).length;
    document.getElementById("statWords").textContent = words.toLocaleString();
    document.getElementById("statSections").textContent = sections;
    document.getElementById("statFiles").textContent = getFileCountFromMeta();
    document.getElementById("statReadTime").textContent = Math.max(1, Math.ceil(words / 200));

    const el = document.getElementById("docContent");
    if (!el) return;

    // Render HTML content
    el.innerHTML = markdownToHtml(markdown);

    // Extract theme & apply full styling (CSS vars + direct inline properties)
    const theme = extractThemeFromMarkdown(markdown);
    for (const [key, value] of Object.entries(theme)) {
        el.style.setProperty("--doc-" + key.replaceAll("_", "-"), value);
    }

    // Direct inline styles guarantee 1:1 preview-to-export visual consistency
    el.style.fontFamily = theme.font_family;
    el.style.backgroundColor = theme.surface;
    el.style.color = theme.text;
    el.style.borderColor = theme.border;

    el.querySelectorAll("h1").forEach(h => {
        h.style.color = theme.heading_color || theme.primary;
        h.style.fontFamily = theme.heading_font || theme.font_family;
        h.style.borderBottomColor = theme.heading_color || theme.primary;
    });

    el.querySelectorAll("h2").forEach(h => {
        h.style.color = theme.heading_color || theme.secondary;
        h.style.fontFamily = theme.heading_font || theme.font_family;
        h.style.borderBottomColor = theme.border;
    });

    el.querySelectorAll("h3, h4, h5, h6").forEach(h => {
        h.style.color = theme.heading_color || theme.text;
        h.style.fontFamily = theme.heading_font || theme.font_family;
    });

    el.querySelectorAll("p, li, td, th").forEach(node => {
        node.style.fontFamily = theme.font_family;
        node.style.color = theme.text;
    });

    el.querySelectorAll("blockquote").forEach(b => {
        b.style.borderLeftColor = theme.accent;
        b.style.backgroundColor = theme.surface_alt || theme.surface;
        b.style.color = theme.muted;
        b.style.fontFamily = theme.font_family;
    });

    el.querySelectorAll("table th").forEach(th => {
        th.style.backgroundColor = theme.surface_alt;
        th.style.borderColor = theme.border;
        th.style.color = theme.text;
    });

    el.querySelectorAll("table td").forEach(td => {
        td.style.borderColor = theme.border;
        td.style.color = theme.text;
    });

    el.querySelectorAll("pre").forEach(pre => {
        pre.style.backgroundColor = theme.code_bg;
        pre.style.color = theme.code_text;
    });

    const headings = buildDocSidebar(markdown);
    const tocNav = document.getElementById("tocNav");
    if (tocNav) {
        tocNav.innerHTML = headings.map(h =>
            '<a class="toc-link" href="#' + escapeHtml(h.id) + '" onclick="scrollToHeading(' + JSON.stringify(h.id) + '); return false;" title="' + escapeHtml(h.title) + '">' +
            escapeHtml(h.title) + "</a>"
        ).join("");
    }

    document.querySelectorAll("#docContent h2").forEach((h2, i) => {
        if (headings[i]) h2.id = headings[i].id;
    });
}

function getFileCountFromMeta() {
    const meta = document.getElementById("docMeta").textContent;
    const match = meta.match(/(\d+)\s+source files/);
    return match ? match[1] : "—";
}

function scrollToHeading(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderRevisionHistory(revisions) {
    document.getElementById("revisionCount").textContent = revisions.length;
    const activeRev = (revisions || []).find(r => r.id === viewingRevisionId) ||
                      (revisions || []).find(r => r.current) ||
                      (revisions || [])[0];
    const versionNum = activeRev ? activeRev.version_number : getCurrentVersionNumber(revisions);

    const currentLabel = document.getElementById("currentRevisionLabel");
    if (currentLabel) currentLabel.textContent = "V" + versionNum;
    const exportLabel = document.getElementById("exportRevisionLabel");
    if (exportLabel) exportLabel.textContent = "V" + versionNum;

    const list = document.getElementById("revisionList");
    if (!list) return;

    if (!revisions.length) {
        list.innerHTML = '<div class="text-muted small py-2">No revisions yet.</div>';
        return;
    }

    list.innerHTML = revisions.map(revision => {
        const isViewing = revision.id === (viewingRevisionId || workspaceState?.current_revision_id);
        const activeClass = isViewing ? " active" : "";
        const currentBadge = revision.current
            ? '<span class="badge bg-secondary revision-current-badge">Current</span>'
            : "";
        const restoreBtn = revision.current
            ? ""
            : '<button type="button" class="btn btn-sm btn-outline-secondary revision-restore" onclick="event.stopPropagation(); restoreRevision(' + revision.id + ')">Restore</button>';

        const summaryText = revision.change_summary || revision.summary || "Documentation revision";

        return '<div class="revision-item' + activeClass + '" role="button" tabindex="0" onclick="selectRevision(' + revision.id + ')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();selectRevision(' + revision.id + ');}">' +
            '<div class="revision-main">' +
                '<div class="d-flex align-items-center gap-2">' +
                    '<span class="fw-semibold">V' + revision.version_number + " · " + escapeHtml(revision.operation) + "</span>" +
                    currentBadge +
                "</div>" +
                '<div class="small text-muted text-truncate">' + escapeHtml(summaryText) + "</div>" +
                '<div class="small text-muted mt-1">' + formatDate(revision.created_at) + "</div>" +
            "</div>" +
            restoreBtn +
        "</div>";
    }).join("");
}

async function selectRevision(revisionId) {
    if (!workspaceState) return;
    const targetRev = (workspaceState.revisions || []).find(r => r.id === revisionId);
    const verNumber = targetRev ? targetRev.version_number : "";
    const switchLabel = verNumber ? ("Switching to V" + verNumber + "...") : "Switching revision...";

    const prevRevisionId = viewingRevisionId;
    const prevMarkdown = currentMarkdown;

    try {
        await DocTransitionController.run({
            mode: "revision-switch",
            label: switchLabel,
            minDuration: DocTransitionController.DURATIONS.REVISION_SWITCH, // 600ms (within 400–700ms)
            task: async () => {
                let rev = (workspaceState.revisions || []).find(r => r.id === revisionId);
                if (!rev || !rev.content) {
                    const fetched = await apiRequest("/api/projects/" + currentProjectId + "/revisions/" + revisionId);
                    const existing = (workspaceState.revisions || []).find(r => r.id === revisionId);
                    if (existing && fetched?.content) {
                        existing.content = fetched.content;
                        rev = existing;
                    } else {
                        rev = fetched;
                    }
                }
                return rev;
            },
            onRender: (rev) => {
                if (!rev || !rev.content) return;
                viewingRevisionId = rev.id;
                currentMarkdown = rev.content;
                renderDocumentation(rev.content);

                const currentLabel = document.getElementById("currentRevisionLabel");
                if (currentLabel) currentLabel.textContent = "V" + rev.version_number;
                const exportLabel = document.getElementById("exportRevisionLabel");
                if (exportLabel) exportLabel.textContent = "V" + rev.version_number;

                renderRevisionHistory(workspaceState.revisions);
            },
            onRollback: (err) => {
                viewingRevisionId = prevRevisionId;
                currentMarkdown = prevMarkdown;
                renderDocumentation(prevMarkdown);
                showToast("Failed to switch revision: " + err.message, "error");
            }
        });
    } catch (_) {
        // Handled
    }
}

function renderChatMessages(messages) {
    const container = document.getElementById("chatMessages");
    const items = messages.length ? messages : [{
        role: "assistant",
        content: "Hi! I can help you edit this documentation. Ask me to remove, add, replace, shorten, expand, or reorganize content. I will propose the change first, and you decide whether to apply it."
    }];
    container.innerHTML = items.map(renderChatMessage).join("");
    container.scrollTop = container.scrollHeight;
}

function renderChatMessage(message) {
    const role = message.role === "user" ? "user" : "assistant";
    let proposalHtml = "";

    if (role === "assistant" && message.proposal && message.proposal.operation !== "NO_CHANGE") {
        const applied = message.proposal.status === "APPLIED";
        proposalHtml =
            '<div class="chat-proposal">' +
            '<div class="small fw-semibold text-uppercase mb-1">' +
            escapeHtml(message.proposal.operation.replaceAll("_", " ")) +
            (applied ? " · Applied" : " · Ready to review") + "</div>" +
            '<div class="small text-muted mb-2">' + escapeHtml(message.proposal.summary || "Proposed documentation change") + "</div>" +
            (applied
                ? '<span class="badge text-bg-success">Applied in revision V' + escapeHtml(String(message.proposal.applied_revision_version || message.proposal.applied_revision_id)) + "</span>"
                : '<div class="d-flex gap-2 flex-wrap">' +
                  '<button class="btn btn-sm btn-outline-primary" onclick="previewProposal(' + message.id + ')"><i class="bi bi-eye"></i> View Change</button>' +
                  '<button class="btn btn-sm btn-primary" onclick="applyProposal(' + message.id + ')"><i class="bi bi-check2"></i> Apply Change</button>' +
                  "</div>") +
            "</div>";
    }

    return '<div class="chat-message ' + role + '">' +
        '<div class="chat-role">' + (role === "user" ? "You" : "Assistant") + "</div>" +
        '<div class="chat-bubble">' + escapeHtml(message.content || "") + "</div>" +
        proposalHtml +
        (message.created_at ? '<div class="chat-time">' + formatDate(message.created_at) + "</div>" : "") +
        "</div>";
}

function getPendingProposal() {
    if (!workspaceState?.messages) return null;
    for (let i = workspaceState.messages.length - 1; i >= 0; i--) {
        const m = workspaceState.messages[i];
        if (m.role === "assistant" && m.proposal && m.proposal.operation !== "NO_CHANGE") {
            if (m.proposal.status !== "APPLIED" && m.proposal.status !== "REJECTED") {
                return m.proposal;
            }
        }
    }
    return null;
}

async function sendChat() {
    if (isChatSubmitting) return;
    const input = document.getElementById("chatInput");
    const button = document.getElementById("sendChatBtn");
    const thinking = document.getElementById("chatThinking");
    const container = document.getElementById("chatMessages");
    const message = input.value.trim();
    if (!message || !currentProjectId || button.disabled) return;

    isChatSubmitting = true;
    button.disabled = true;
    input.value = "";
    input.disabled = true;

    // Immediately render user's message in the conversation
    if (container) {
        const userMsgEl = document.createElement("div");
        userMsgEl.className = "chat-message user";
        userMsgEl.innerHTML =
            '<div class="chat-role">You</div>' +
            '<div class="chat-bubble">' + escapeHtml(message) + '</div>' +
            '<div class="chat-time">Just now</div>';
        container.appendChild(userMsgEl);
        container.scrollTop = container.scrollHeight;
    }

    if (thinking) thinking.hidden = false;

    // Trigger editing animation ONLY on confirmation of a pending proposal
    const pending = getPendingProposal();
    const cleanLower = message.trim().toLowerCase().replace(/[^\w\s]/g, "");
    const isConfirmation = Boolean(pending) && ([
        "yes", "yes please", "apply", "apply change", "apply changes", "apply it",
        "confirm", "proceed", "sure", "go ahead", "yep", "yeah", "ok", "okay",
        "do it", "yes do it", "accept", "please apply", "looks good", "sounds good"
    ].includes(cleanLower) || cleanLower.startsWith("yes ") || cleanLower.startsWith("apply "));

    if (isConfirmation) {
        try {
            await DocTransitionController.run({
                mode: "ai-edit",
                label: "AI is updating documentation...",
                minDuration: DocTransitionController.DURATIONS.AI_EDIT,
                task: async () => {
                    await apiRequest("/api/projects/" + currentProjectId + "/chat", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ message })
                    });
                    return await apiRequest("/api/projects/" + currentProjectId + "/workspace");
                },
                onRender: (newWorkspace) => {
                    workspaceState = newWorkspace;
                    viewingRevisionId = newWorkspace.current_revision_id;
                    currentMarkdown = newWorkspace.current_documentation;
                    renderDocumentation(currentMarkdown);
                    renderRevisionHistory(newWorkspace.revisions);
                    renderChatMessages(newWorkspace.messages);
                    renderExportLibrary(newWorkspace);
                    updateRevisionButtons(newWorkspace);
                },
                onRollback: (err) => {
                    input.value = message;
                    appendChatError("I couldn't complete that response: " + err.message);
                    showToast(err.message, "error");
                }
            });
        } catch (_) {
            // Handled in onRollback
        } finally {
            isChatSubmitting = false;
            button.disabled = false;
            input.disabled = false;
            if (thinking) thinking.hidden = true;
            input.focus();
        }
        return;
    }

    try {
        await apiRequest("/api/projects/" + currentProjectId + "/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message })
        });
        await loadWorkspace();
    } catch (err) {
        input.value = message;
        appendChatError("I couldn't complete that response: " + err.message);
        showToast(err.message, "error");
    } finally {
        isChatSubmitting = false;
        button.disabled = false;
        input.disabled = false;
        if (thinking) thinking.hidden = true;
        input.focus();
    }
}

function appendChatError(message) {
    const container = document.getElementById("chatMessages");
    if (!container) return;
    const item = document.createElement("div");
    item.className = "chat-message assistant chat-error";
    const role = document.createElement("div");
    role.className = "chat-role";
    role.textContent = "Assistant · Unable to respond";
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    bubble.textContent = String(message || "The assistant could not complete this request. Please try again.");
    item.append(role, bubble);
    container.appendChild(item);
    container.scrollTop = container.scrollHeight;
}

function findChatMessage(messageId) {
    return (workspaceState?.messages || []).find(message => message.id === messageId);
}

function getCurrentVersionNumber(revisions) {
    const current = (revisions || []).find(revision => revision.current);
    return current?.version_number || 1;
}

function previewProposal(messageId) {
    const message = findChatMessage(messageId);
    if (!message?.proposal) return;
    const proposal = message.proposal;
    let html = '<div class="mb-3"><strong>Operation:</strong> ' + escapeHtml(proposal.operation.replaceAll("_", " ")) + "</div>" +
        '<div class="mb-3"><strong>Summary:</strong> ' + escapeHtml(proposal.summary || "") + "</div>";
    if (proposal.target) {
        html += '<div class="diff-label">Current text</div><pre class="diff-minus">' + escapeHtml(proposal.target) + "</pre>";
    }
    if (proposal.replacement) {
        html += '<div class="diff-label">Proposed text</div><pre class="diff-plus">' + escapeHtml(proposal.replacement) + "</pre>";
    } else if (proposal.operation === "REMOVE_TEXT" || proposal.operation === "REMOVE_SECTION") {
        html += '<div class="diff-label">Result</div><pre class="diff-plus">The selected content will be removed.</pre>';
    }
    document.getElementById("revisionPreviewBody").innerHTML = html;
    revisionModal.show();
}

async function applyProposal(messageId) {
    if (!confirm("Apply this documentation change? A new revision will be created, and the previous revision will remain available for Undo.")) return;
    try {
        await DocTransitionController.run({
            mode: "ai-edit",
            label: "Applying AI documentation modifications...",
            minDuration: DocTransitionController.DURATIONS.AI_EDIT,
            task: async () => {
                await apiRequest("/api/projects/" + currentProjectId + "/chat/apply", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ message_id: messageId })
                });
                return await apiRequest("/api/projects/" + currentProjectId + "/workspace");
            },
            onRender: (newWorkspace) => {
                workspaceState = newWorkspace;
                viewingRevisionId = newWorkspace.current_revision_id;
                currentMarkdown = newWorkspace.current_documentation;
                renderDocumentation(currentMarkdown);
                renderRevisionHistory(newWorkspace.revisions);
                renderChatMessages(newWorkspace.messages);
                renderExportLibrary(newWorkspace);
                updateRevisionButtons(newWorkspace);
                showToast("Change applied successfully.");
            },
            onRollback: (err) => {
                showToast(err.message, "error");
            }
        });
    } catch (_) {
        // Handled
    }
}

async function undoChange() {
    try {
        await DocTransitionController.run({
            mode: "revision-switch",
            label: "Undoing last change...",
            minDuration: 800,
            task: async () => {
                const response = await apiRequest("/api/projects/" + currentProjectId + "/chat/undo", { method: "POST" });
                const ws = await apiRequest("/api/projects/" + currentProjectId + "/workspace");
                return { response, ws };
            },
            onRender: ({ response, ws }) => {
                workspaceState = ws;
                viewingRevisionId = ws.current_revision_id;
                currentMarkdown = ws.current_documentation;
                renderDocumentation(currentMarkdown);
                renderRevisionHistory(ws.revisions);
                renderChatMessages(ws.messages);
                renderExportLibrary(ws);
                updateRevisionButtons(ws);
                showToast(response.message);
            },
            onRollback: (err) => {
                showToast(err.message, "error");
            }
        });
    } catch (_) {}
}

async function redoChange() {
    try {
        await DocTransitionController.run({
            mode: "revision-switch",
            label: "Redoing documentation change...",
            minDuration: 800,
            task: async () => {
                const response = await apiRequest("/api/projects/" + currentProjectId + "/chat/redo", { method: "POST" });
                const ws = await apiRequest("/api/projects/" + currentProjectId + "/workspace");
                return { response, ws };
            },
            onRender: ({ response, ws }) => {
                workspaceState = ws;
                viewingRevisionId = ws.current_revision_id;
                currentMarkdown = ws.current_documentation;
                renderDocumentation(currentMarkdown);
                renderRevisionHistory(ws.revisions);
                renderChatMessages(ws.messages);
                renderExportLibrary(ws);
                updateRevisionButtons(ws);
                showToast(response.message);
            },
            onRollback: (err) => {
                showToast(err.message, "error");
            }
        });
    } catch (_) {}
}

async function restoreRevision(revisionId) {
    const selected = (workspaceState?.revisions || []).find(item => item.id === revisionId);
    const versionLabel = selected?.version_number || revisionId;
    if (!confirm("Restore revision V" + versionLabel + "? The current revision will remain in history.")) return;
    try {
        await DocTransitionController.run({
            mode: "ai-edit",
            label: "Restoring revision V" + versionLabel + "...",
            minDuration: 1800,
            task: async () => {
                const response = await apiRequest("/api/projects/" + currentProjectId + "/chat/restore/" + revisionId, { method: "POST" });
                const ws = await apiRequest("/api/projects/" + currentProjectId + "/workspace");
                return { response, ws };
            },
            onRender: ({ response, ws }) => {
                workspaceState = ws;
                viewingRevisionId = ws.current_revision_id;
                currentMarkdown = ws.current_documentation;
                renderDocumentation(currentMarkdown);
                renderRevisionHistory(ws.revisions);
                renderChatMessages(ws.messages);
                renderExportLibrary(ws);
                updateRevisionButtons(ws);
                showToast(response.message);
            },
            onRollback: (err) => {
                showToast(err.message, "error");
            }
        });
    } catch (_) {}
}

function updateRevisionButtons(workspace) {
    document.getElementById("undoBtn").disabled = !workspace.can_undo;
    document.getElementById("redoBtn").disabled = !workspace.can_redo;
}

async function generateNow(projectId) {
    const controller = new AbortController();
    showLoading("Generating Documentation with Gemini", {
        onCancel: () => {
            controller.abort();
            fetch(API_BASE + "/api/projects/" + projectId + "/generate/cancel", { method: "POST" }).catch(() => {});
        },
        progressUrl: "/api/projects/" + projectId + "/generate/progress"
    });

    try {
        const result = await apiRequest("/api/projects/" + projectId + "/generate", {
            method: "POST",
            signal: controller.signal
        });
        updateLoadingProgress(100, "Generation completed");
        await new Promise(resolve => setTimeout(resolve, 350));
        showToast(result.message || "Documentation generated!");
        await loadDocumentation(projectId);
    } catch (err) {
        if (err?.name === "AbortError" || err?.message?.includes("cancelled")) {
            showToast("Documentation generation was cancelled.", "info");
        } else {
            showToast(err.message, "error");
        }
    } finally {
        hideLoading();
    }
}

async function downloadDoc(format, buttonId) {
    if (!currentProjectId) return;
    const button = document.getElementById(buttonId);
    const originalHtml = button?.innerHTML;
    if (button) {
        button.disabled = true;
        button.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Exporting...';
    }
    try {
        let url = "/api/projects/" + currentProjectId + "/download/" + format;
        if (viewingRevisionId) {
            url += "?revision_id=" + encodeURIComponent(viewingRevisionId);
        }
        const res = await fetch(url);
        if (!res.ok) {
            let message = "Export failed";
            try {
                const payload = await res.json();
                message = payload.detail || message;
            } catch (_) {}
            throw new Error(message);
        }
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objUrl;
        const disp = res.headers.get("Content-Disposition") || "";
        const match = disp.match(/filename="([^"]+)"/i);
        a.download = match ? match[1] : "documentation." + format;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objUrl);
        showToast("Download " + format.toUpperCase() + " started");
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        if (button) {
            button.disabled = false;
            button.innerHTML = originalHtml;
        }
    }
}

function renderExportLibrary(workspace) {
    const list = document.getElementById("exportList");
    const badge = document.getElementById("exportRevisionLabel");
    if (!list) return;

    const activeRev = (workspace?.revisions || []).find(r => r.id === viewingRevisionId) ||
                      (workspace?.revisions || []).find(r => r.current) ||
                      (workspace?.revisions || [])[0];
    const revision = activeRev ? activeRev.version_number : getCurrentVersionNumber(workspace?.revisions || []);
    if (badge) badge.textContent = "V" + revision;

    const files = [
        {
            format: "pdf",
            title: "PDF Document",
            icon: "bi-file-earmark-pdf",
            description: "Professional PDF export of the current documentation revision."
        },
        {
            format: "jpg",
            title: "JPG Document",
            icon: "bi-file-earmark-image",
            description: "High-resolution JPG export of the current documentation revision."
        },
        {
            format: "markdown",
            title: "Markdown Source",
            icon: "bi-markdown",
            description: "The editable Markdown source used by the documentation workspace."
        }
    ];

    list.innerHTML = files.map(file =>
        '<button type="button" class="export-item" onclick="openExportDetails(\'' + file.format + '\')">' +
            '<span class="export-icon"><i class="bi ' + file.icon + '"></i></span>' +
            '<span class="export-copy"><strong>' + file.title + '</strong><small>' + file.description + '</small></span>' +
            '<i class="bi bi-chevron-right export-arrow"></i>' +
        '</button>'
    ).join("");
}

function openExportDetails(format) {
    const selectedRev = (workspaceState?.revisions || []).find(r => r.id === viewingRevisionId);
    const revision = selectedRev ? selectedRev.version_number : getCurrentVersionNumber(workspaceState?.revisions || []);
    const meta = {
        pdf: {
            title: "PDF Document",
            icon: "bi-file-earmark-pdf",
            description: "A professional multi-page PDF generated from the current documentation revision.",
            action: '<button type="button" class="btn btn-primary" onclick="downloadExportFromModal(\'pdf\')"><i class="bi bi-download"></i> Download PDF</button>'
        },
        jpg: {
            title: "JPG Document",
            icon: "bi-file-earmark-image",
            description: "A high-resolution JPG export generated from the current documentation revision.",
            action: '<button type="button" class="btn btn-primary" onclick="downloadExportFromModal(\'jpg\')"><i class="bi bi-download"></i> Download JPG</button>'
        },
        markdown: {
            title: "Markdown Source",
            icon: "bi-markdown",
            description: "The current editable Markdown content used by the workspace.",
            action: '<button type="button" class="btn btn-primary" onclick="copyDoc(); infoModal?.hide();"><i class="bi bi-clipboard"></i> Copy Markdown</button>'
        }
    };
    const selected = meta[format] || meta.markdown;
    document.getElementById("infoModalTitle").innerHTML =
        '<i class="bi ' + selected.icon + '"></i> ' + selected.title;
    document.getElementById("infoModalBody").innerHTML =
        '<div class="export-detail">' +
            '<div class="export-detail-badge">Revision V' + revision + '</div>' +
            '<p>' + selected.description + '</p>' +
            '<dl class="export-detail-list">' +
                '<dt>Project</dt><dd>' + escapeHtml(document.getElementById("docTitle")?.textContent || "Current project") + '</dd>' +
                '<dt>Status</dt><dd>Ready to export</dd>' +
                '<dt>Source</dt><dd>Current approved documentation revision</dd>' +
            '</dl>' +
        '</div>';
    document.getElementById("infoModalFooter").innerHTML =
        selected.action + '<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Close</button>';
    infoModal?.show();
}

function downloadExportFromModal(format) {
    infoModal?.hide();
    const buttonId = format === "pdf" ? "downloadPdfBtn" : "downloadJpgBtn";
    downloadDoc(format, buttonId);
}

function copyDoc() {
    if (!currentMarkdown) return;
    navigator.clipboard.writeText(currentMarkdown).then(() => showToast("Copied to clipboard!"))
        .catch(() => showToast("Copy failed", "error"));
}

async function regenerateDoc() {
    if (!currentProjectId) return;
    if (!confirm("Regenerate documentation? The new document will become a new revision, and previous revisions will remain available.")) return;
    await generateNow(currentProjectId);
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("\"", "&quot;")
        .replaceAll("'", "&#039;");
}
