/**
 * Upload page — ZIP upload, extract, and trigger AI generation.
 */

let uploadedProjectId = null;
let selectedZipFile = null;
const MAX_ZIP_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

document.addEventListener("DOMContentLoaded", () => {
    checkGeminiStatus();
    setupUploadZone();
    document.getElementById("uploadForm").addEventListener("submit", handleUpload);
    document.getElementById("generateBtn").addEventListener("click", handleGenerate);
});

function setupUploadZone() {
    const zone = document.getElementById("uploadZone");
    const input = document.getElementById("zipInput");

    zone.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
        if (input.files.length > 0) selectFile(input.files[0]);
    });

    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("dragover"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
    zone.addEventListener("drop", (e) => {
        e.preventDefault();
        zone.classList.remove("dragover");
        if (e.dataTransfer.files.length > 0) selectFile(e.dataTransfer.files[0]);
    });
}

const ALLOWED_UPLOAD_EXTS = [".zip", ".json", ".txt", ".md", ".py", ".js", ".ts", ".html", ".css", ".csv", ".yaml", ".yml"];

function selectFile(file) {
    const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.includes(ext)) {
        showToast("Please select a .zip, .json, or source file", "error");
        return;
    }
    if (file.size > MAX_ZIP_SIZE_BYTES) {
        showToast("ZIP exceeds 200MB limit", "error");
        selectedZipFile = null;
        document.getElementById("selectedFile").classList.add("d-none");
        return;
    }
    selectedZipFile = file;
    const el = document.getElementById("selectedFile");
    el.textContent = file.name + " (" + (file.size / 1024).toFixed(1) + " KB)";
    el.classList.remove("d-none");
}

async function handleUpload(e) {
    e.preventDefault();

    const name = document.getElementById("projectName").value.trim();
    if (!name) { showToast("Enter a project name", "error"); return; }
    if (!selectedZipFile) { showToast("Select a ZIP file", "error"); return; }

    const formData = new FormData();
    formData.append("name", name);
    formData.append("zip_file", selectedZipFile);

    const controller = new AbortController();
    showLoading("Uploading and extracting files...", {
        onCancel: () => controller.abort()
    });

    try {
        const result = await fetch("/api/upload", {
            method: "POST",
            body: formData,
            signal: controller.signal
        });
        const text = await result.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            throw new Error("Server error — please restart the app and try again");
        }
        if (!result.ok) throw new Error(data.detail || "Upload failed");

        uploadedProjectId = data.id;

        document.getElementById("uploadMessage").textContent = data.message;
        document.getElementById("fileCount").textContent = data.file_count;
        document.getElementById("fileList").textContent = data.file_list;
        document.getElementById("postUpload").classList.remove("d-none");
        document.getElementById("uploadBtn").disabled = true;

        showToast("ZIP uploaded successfully!");

    } catch (err) {
        if (err?.name === "AbortError") {
            showToast("Upload stopped.", "error");
        } else {
            showToast(err.message, "error");
        }
    } finally {
        hideLoading();
    }
}

async function handleGenerate() {
    if (!uploadedProjectId) return;

    const controller = new AbortController();
    showLoading("Generating Documentation with Gemini", {
        onCancel: () => {
            controller.abort();
            fetch(`/api/projects/${uploadedProjectId}/generate/cancel`, { method: "POST" }).catch(() => {});
        },
        progressUrl: `/api/projects/${uploadedProjectId}/generate/progress`
    });

    try {
        const type = document.getElementById('docType')?.value || 'README';
        const result = await apiRequest(`/api/projects/${uploadedProjectId}/generate?doc_type=${encodeURIComponent(type)}`, {
            method: "POST",
            signal: controller.signal
        });

        updateLoadingProgress(100, "Generation completed");
        await new Promise(resolve => setTimeout(resolve, 350));
        showToast(result.message || "Documentation generated!");
        window.location.href = `/documentation?id=${uploadedProjectId}`;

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
