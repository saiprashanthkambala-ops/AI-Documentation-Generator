from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.database.models import Base, Project
from backend.services.documentation_assistant import SYSTEM_PROMPT, apply_proposal
from backend.services.revision_service import create_revision, current_revision, redo, undo


def test_remove_exact_text():
    original = "# Doc\n\nKeep this.\n\nRemove this sentence.\n\nKeep this too."
    updated, change = apply_proposal(
        original,
        {
            "operation": "REMOVE_TEXT",
            "target": "Remove this sentence.",
            "replacement": "",
        },
    )
    assert "Remove this sentence." not in updated
    assert "Keep this." in updated
    assert change["operation"] == "REMOVE_TEXT"


def test_replace_requires_unique_target():
    original = "# Doc\n\nSame text.\n\nSame text."
    try:
        apply_proposal(
            original,
            {
                "operation": "REPLACE_TEXT",
                "target": "Same text.",
                "replacement": "Changed.",
            },
        )
    except ValueError as exc:
        assert "multiple times" in str(exc)
    else:
        raise AssertionError("Expected ambiguous target to be rejected")


def test_add_after_anchor():
    original = "# Doc\n\n## Features\n\n- One"
    updated, _ = apply_proposal(
        original,
        {
            "operation": "ADD_AFTER",
            "target": "## Features",
            "replacement": "New paragraph.",
        },
    )
    assert "## Features\n\nNew paragraph." in updated


def test_revision_undo_redo_persists():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()

    project = Project(name="Revision Test", generated_documentation="# V1")
    db.add(project)
    db.commit()
    db.refresh(project)

    first = create_revision(project, db, "# V1", "GENERATE", "Initial")
    second = create_revision(project, db, "# V2", "REPLACE_TEXT", "Changed")
    third = create_revision(project, db, "# V3", "ADD_AFTER", "Added")

    assert first.version_number == 1
    assert second.version_number == 2
    assert third.version_number == 3
    assert current_revision(project, db).content == "# V3"

    restored, _ = undo(project, db)
    assert restored.version_number == 2
    assert current_revision(project, db).content == "# V2"

    restored, _ = redo(project, db)
    assert restored.version_number == 3
    assert current_revision(project, db).content == "# V3"

    db.close()



def test_rewrite_document_supports_broad_transformation():
    original = "# Crime Analysis\n\n## Overview\n\nA concise description."
    updated, change = apply_proposal(
        original,
        {
            "operation": "REWRITE_DOCUMENT",
            "target": "",
            "replacement": "# Crime Analysis\n\n## Overview\n\nA more detailed, human-readable description based on the supplied evidence.\n",
        },
    )
    assert updated.startswith("# Crime Analysis")
    assert "more detailed" in updated
    assert change["operation"] == "REWRITE_DOCUMENT"


def test_rewrite_document_rejects_non_markdown():
    try:
        apply_proposal(
            "# Doc",
            {
                "operation": "REWRITE_DOCUMENT",
                "target": "",
                "replacement": "plain text only",
            },
        )
    except ValueError as exc:
        assert "Markdown with a heading" in str(exc)
    else:
        raise AssertionError("Expected invalid full-document proposal to be rejected")



def test_style_document_adds_theme_metadata_without_changing_text():
    original = "# Crime Analysis\n\n## Problem Statement\n\nInvestigators need connected evidence."
    updated, change = apply_proposal(
        original,
        {
            "operation": "STYLE_DOCUMENT",
            "target": "",
            "replacement": "",
            "theme": {
                "primary": "#123456",
                "secondary": "#234567",
                "accent": "#345678",
                "text": "#456789",
                "muted": "#56789a",
                "surface": "#f4f7fb",
                "surface_alt": "#eaf0f7",
                "border": "#c8d2df",
                "code_bg": "#101827",
                "code_text": "#e2e8f0",
            },
        },
    )
    assert "Crime Analysis" in updated
    assert "Investigators need connected evidence." in updated
    assert "DOC_THEME:" in updated
    assert change["operation"] == "STYLE_DOCUMENT"


def test_style_document_rejects_missing_theme():
    try:
        apply_proposal(
            "# Doc",
            {
                "operation": "STYLE_DOCUMENT",
                "target": "",
                "replacement": "",
            },
        )
    except ValueError as exc:
        assert "color theme" in str(exc)
    else:
        raise AssertionError("Expected missing theme to be rejected")



def test_style_theme_is_not_silent_when_model_returns_current_palette():
    from backend.services.document_theme import DEFAULT_THEME, ALTERNATE_THEME, ensure_distinct_theme

    selected = ensure_distinct_theme(DEFAULT_THEME, DEFAULT_THEME)
    assert selected == ALTERNATE_THEME



def test_documentation_skill_is_loaded_into_api_chatbot_system_prompt():
    assert "documentation-default-format" in SYSTEM_PROMPT
    assert "PRECISION > CREATIVITY" in SYSTEM_PROMPT
    assert "Only the requested target and property differ" in SYSTEM_PROMPT
    assert "NO_CHANGE, REMOVE_TEXT, REMOVE_SECTION" in SYSTEM_PROMPT


def test_ui_contract_keeps_maintenance_out_and_profile_in():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    for page in ["index.html", "upload.html", "history.html", "documentation.html"]:
        content = (root / "frontend" / page).read_text(encoding="utf-8")
        assert "/maintenance" not in content

    profile = (root / "frontend" / "profile.html").read_text(encoding="utf-8")
    theme = (root / "frontend" / "js" / "theme.js").read_text(encoding="utf-8")
    assert "profile-trigger" in theme
    assert 'id="profileForm"' in profile


def test_ui_contract_has_cancellable_generation_and_chat_thinking_state():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    api = (root / "frontend" / "js" / "api.js").read_text(encoding="utf-8")
    documentation = (root / "frontend" / "js" / "documentation.js").read_text(encoding="utf-8")
    page = (root / "frontend" / "documentation.html").read_text(encoding="utf-8")

    assert "AbortController" in documentation
    assert "controller.abort()" in documentation
    assert "chatThinking" in documentation
    assert "loadingCancelBtn" in api
    assert "loadingProgressBar" in api
    assert "loadingPercent" in api
    assert "loadingElapsed" in api
    assert "progressUrl" in documentation
    assert "Estimated progress" in api
    assert "Generated Files" in page


def test_ui_contract_supports_upload_cancellation_and_equal_home_cards():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    upload = (root / "frontend" / "js" / "upload.js").read_text(encoding="utf-8")
    style = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")

    assert "AbortController" in upload
    assert "controller.abort()" in upload
    assert "step-card-row" in style
    assert "grid-template-columns: repeat(3" in style


def test_ui_precision_contract():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    home = (root / "frontend" / "index.html").read_text(encoding="utf-8")
    style = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")
    upload = (root / "frontend" / "js" / "upload.js").read_text(encoding="utf-8")

    assert home.count('class="card feature-card step-card p-4 text-center"') == 3
    assert ".chat-message.user .chat-bubble" in style
    assert "width: fit-content" in style
    assert ".step-card-row" in style
    assert "grid-template-columns: 1fr" in style
    assert 'showLoading("Uploading and extracting files..."' in upload
    assert "controller.abort()" in upload
    assert "signal: controller.signal" in upload
    assert 'background-image:' in style
    assert "body[data-theme=\"light\"] .card" in style


def test_profile_ui_uses_single_unified_card():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    profile = (root / "frontend" / "profile.html").read_text(encoding="utf-8")

    assert 'class="card profile-card"' in profile
    assert 'class="profile-card-header"' in profile
    assert '<section class="hero profile-hero">' not in profile


def test_upload_limits_are_200_mb():
    from backend.config import settings

    assert settings.MAX_ZIP_SIZE_MB == 200
    assert settings.MAX_EXTRACTED_SIZE_MB == 200


def test_extract_json_conversational_plain_text():
    from backend.services.documentation_assistant import _extract_json

    raw = "This is a detailed explanation of the project architecture and features."
    result = _extract_json(raw)
    assert result is not None
    assert result["operation"] == "NO_CHANGE"
    assert "detailed explanation" in result["reply"]


def test_extract_json_markdown_fenced():
    from backend.services.documentation_assistant import _extract_json

    raw = '```json\n{"reply": "Added section", "operation": "APPEND", "summary": "Appended", "target": "", "replacement": "## New Section"}\n```'
    result = _extract_json(raw)
    assert result is not None
    assert result["operation"] == "APPEND"
    assert result["replacement"] == "## New Section"


def test_extract_json_embedded_in_text():
    from backend.services.documentation_assistant import _extract_json

    raw = 'Here is the proposal:\n{"reply": "Done", "operation": "NO_CHANGE", "summary": "None", "target": "", "replacement": ""}\nHope this helps!'
    result = _extract_json(raw)
    assert result is not None
    assert result["operation"] == "NO_CHANGE"


def test_style_document_font_family_arial():
    from backend.services.documentation_assistant import apply_proposal
    from backend.services.document_theme import extract_theme

    initial_doc = "# Sample Title\n\nThis is sample documentation content."
    updated, meta = apply_proposal(
        initial_doc,
        {
            "operation": "STYLE_DOCUMENT",
            "target": "",
            "replacement": "",
            "theme": {"font_family": "Arial"},
        },
    )
    theme = extract_theme(updated)
    assert "Arial" in theme["font_family"]
    assert "Sample Title" in updated
    assert "sample documentation content" in updated


def test_style_document_heading_color_and_dark_mode():
    from backend.services.documentation_assistant import apply_proposal
    from backend.services.document_theme import extract_theme

    initial_doc = "# Title\n\n## Section\n\nText."
    updated, _ = apply_proposal(
        initial_doc,
        {
            "operation": "STYLE_DOCUMENT",
            "target": "",
            "replacement": "",
            "theme": {
                "heading_color": "#1e3a8a",
                "theme_mode": "dark",
                "surface": "#0f172a",
                "text": "#f1f5f9",
            },
        },
    )
    theme = extract_theme(updated)
    assert theme["heading_color"] == "#1e3a8a"
    assert theme["theme_mode"] == "dark"
    assert theme["surface"] == "#0f172a"
    assert "## Section" in updated


def test_chat_confirmation_workflow_yes_and_no(tmp_path, monkeypatch):
    import json
    from fastapi.testclient import TestClient
    from backend.main import app
    from backend.database.db import get_db, Base
    from backend.database.models import Project, DocumentationRevision, ChatMessage
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    db_path = tmp_path / "test_chat.db"
    engine = create_engine(f"sqlite:///{db_path}")
    TestingSession = sessionmaker(bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    db = TestingSession()
    project = Project(
        name="Test Project",
        file_count=5,
        file_list="main.py,README.md",
        status="completed",
        generated_documentation="# Original Documentation\n\nContent here.",
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    rev1 = DocumentationRevision(
        project_id=project.id,
        version_number=1,
        content="# Original Documentation\n\nContent here.",
        operation="INITIAL",
        change_summary="Initial revision",
    )
    db.add(rev1)
    db.commit()
    db.refresh(rev1)
    rev1_id = rev1.id

    # Simulate assistant message with pending proposal
    pending_proposal = {
        "reply": "I have prepared the changes to update the font family to Arial across the document. Would you like me to apply these changes?",
        "operation": "STYLE_DOCUMENT",
        "summary": "Update font to Arial",
        "target": "",
        "replacement": "",
        "theme": {"font_family": "Arial"},
        "status": "READY",
    }
    asst_msg = ChatMessage(
        project_id=project.id,
        revision_id=rev1_id,
        role="assistant",
        content=pending_proposal["reply"],
        proposal_json=json.dumps(pending_proposal),
    )
    db.add(asst_msg)
    db.commit()
    project_id = project.id
    db.close()

    client = TestClient(app)

    # 1. User confirms with "Yes"
    res = client.post(f"/api/projects/{project_id}/chat", json={"message": "Yes, please apply."})
    assert res.status_code == 200
    data = res.json()
    assert data["current_revision_id"] > rev1_id
    assert "Arial" in data["current_documentation"]
    assert "applied" in data["message"]["content"].lower()

    # 2. Check rejection workflow on a new proposal
    db = TestingSession()
    rev2 = db.query(DocumentationRevision).filter_by(id=data["current_revision_id"]).first()
    rev2_id = rev2.id
    new_pending = {
        "reply": "I can remove Section 2. Would you like me to apply these changes?",
        "operation": "REMOVE_TEXT",
        "summary": "Remove Section 2",
        "target": "Content here.",
        "replacement": "",
        "status": "READY",
    }
    asst_msg2 = ChatMessage(
        project_id=project_id,
        revision_id=rev2_id,
        role="assistant",
        content=new_pending["reply"],
        proposal_json=json.dumps(new_pending),
    )
    db.add(asst_msg2)
    db.commit()
    db.close()

    res_no = client.post(f"/api/projects/{project_id}/chat", json={"message": "No, cancel that."})
    assert res_no.status_code == 200
    data_no = res_no.json()
    assert data_no["current_revision_id"] == rev2_id
    assert "Content here." in data_no["current_documentation"]
    assert "not applied" in data_no["message"]["content"].lower()

    app.dependency_overrides.clear()


def test_ui_contract_has_frosted_glass_sparkle_animation():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    css = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")
    html = (root / "frontend" / "documentation.html").read_text(encoding="utf-8")
    js = (root / "frontend" / "js" / "documentation.js").read_text(encoding="utf-8")

    assert "doc-editing-overlay" in css
    assert "doc-editing-sparkle-center" in css
    assert "docSparkleRotate" in css
    assert "docSparkleTwinkle" in css
    assert "docEditingOverlay" in html
    assert "showDocEditingAnimation" in js
    assert "hideDocEditingAnimation" in js


def test_default_document_theme_font_is_sans_serif():
    from backend.services.document_theme import DEFAULT_THEME, FONT_ALIASES, DARK_THEME, sanitize_font

    assert "Times New Roman" not in DEFAULT_THEME["font_family"]
    assert DEFAULT_THEME["font_family"] == "Arial, Helvetica, sans-serif"
    assert DEFAULT_THEME["heading_font"] == "Arial, Helvetica, sans-serif"
    assert DARK_THEME["font_family"] == "Arial, Helvetica, sans-serif"

    assert "century" in FONT_ALIASES
    assert "Century" in FONT_ALIASES["century"]
    assert sanitize_font("century") == "Century Gothic, Century, sans-serif"
    assert sanitize_font("Arial") == "Arial, Helvetica, sans-serif"


def test_get_project_revision_endpoint_and_switching(tmp_path):
    from fastapi.testclient import TestClient
    from backend.main import app
    from backend.database.db import get_db, Base
    from backend.database.models import Project, DocumentationRevision

    db_path = tmp_path / "test_rev.db"
    engine = create_engine(f"sqlite:///{db_path}")
    TestingSession = sessionmaker(bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    try:
        db = TestingSession()
        project = Project(
            name="Revision Switching Test",
            file_count=2,
            file_list="main.py",
            status="completed",
            generated_documentation="# V1 Original Content (Arial)",
        )
        db.add(project)
        db.commit()
        db.refresh(project)

        rev1 = create_revision(project, db, "# V1 Original Content (Arial)", "GENERATE", "Original document")
        rev2 = create_revision(
            project,
            db,
            "<!-- DOC_THEME: {\"font_family\": \"Century Gothic, Century, sans-serif\"} -->\n# V2 Content",
            "STYLE_DOCUMENT",
            "Updated font to Century",
        )
        p_id = project.id
        r1_id = rev1.id
        r2_id = rev2.id
        db.close()

        client = TestClient(app)

        # 1. Fetch revision 1
        res1 = client.get(f"/api/projects/{p_id}/revisions/{r1_id}")
        assert res1.status_code == 200
        d1 = res1.json()
        assert d1["version_number"] == 1
        assert d1["content"] == "# V1 Original Content (Arial)"
        assert d1["summary"] == "Original document"

        # 2. Fetch revision 2
        res2 = client.get(f"/api/projects/{p_id}/revisions/{r2_id}")
        assert res2.status_code == 200
        d2 = res2.json()
        assert d2["version_number"] == 2
        assert "Century" in d2["content"]

        # 3. Workspace should include both revisions with content populated
        res_ws = client.get(f"/api/projects/{p_id}/workspace")
        assert res_ws.status_code == 200
        ws_data = res_ws.json()
        assert len(ws_data["revisions"]) == 2
        assert ws_data["revisions"][0]["content"] is not None
        assert ws_data["revisions"][1]["content"] is not None

        # 4. Download endpoints accept revision_id
        res_pdf = client.get(f"/api/projects/{p_id}/download/pdf?revision_id={r1_id}")
        assert res_pdf.status_code == 200
        assert res_pdf.headers["content-type"] == "application/pdf"
    finally:
        app.dependency_overrides.clear()


def test_ui_contracts_toc_and_double_sparkles():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    css = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")
    html = (root / "frontend" / "documentation.html").read_text(encoding="utf-8")
    js = (root / "frontend" / "js" / "documentation.js").read_text(encoding="utf-8")

    # Sidebar TOC CSS contracts (preventing concatenation and horizontal overflow)
    assert "#tocNav" in css
    assert "overflow-wrap: anywhere" in css
    assert "word-break: normal" in css
    assert "white-space: normal" in css
    assert "display: block" in css

    # Revision Card clickable & cursor pointer
    assert ".revision-item" in css
    assert "cursor: pointer" in css
    assert "selectRevision" in js
    assert "viewingRevisionId" in js

    # Double-sparkle frosted glass animation contracts
    assert "doc-sparkle-large" in css
    assert "doc-sparkle-orbit-track" in css
    assert "doc-sparkle-small" in css
    assert "doc-content-wrapper.editing" in css
    assert "docLargeSparkleRotate" in css
    assert "docSmallSparkleOrbit" in css
    assert "docSmallSparkleTwinkle" in css

    assert "doc-sparkle-large" in html
    assert "doc-sparkle-orbit-track" in html
    assert "doc-sparkle-small" in html
    assert "docEditingLabel" in html
    assert "docContentWrapper" in html


def test_document_theme_color_names_and_presets():
    from backend.services.document_theme import normalize_theme, extract_theme, apply_theme, LIGHT_BLUE_THEME

    # Test named colors
    theme_blue = normalize_theme({"heading_color": "blue"})
    assert theme_blue["heading_color"] == "#2563eb"

    theme_navy = normalize_theme({"heading_color": "navy"})
    assert theme_navy["heading_color"] == "#1e3a8a"

    theme_lightblue = normalize_theme({"heading_color": "light blue"})
    assert theme_lightblue["heading_color"] == "#0284c7"

    # Test theme presets
    theme_preset = normalize_theme({"theme_mode": "light_blue"})
    assert theme_preset["primary"] == LIGHT_BLUE_THEME["primary"]
    assert theme_preset["surface"] == LIGHT_BLUE_THEME["surface"]
    assert theme_preset["heading_color"] == LIGHT_BLUE_THEME["heading_color"]

    # Test apply and extract
    md = "# Sample Document\n\nSome paragraph."
    themed_md = apply_theme(md, {"theme_mode": "light_blue", "font_family": "Century"})
    extracted = extract_theme(themed_md)
    assert extracted["heading_color"] == LIGHT_BLUE_THEME["heading_color"]
    assert "Century" in extracted["font_family"]


def test_preview_synchronization_and_revision_persistence(tmp_path):
    from fastapi.testclient import TestClient
    from backend.main import app
    from backend.database.db import get_db, Base
    from backend.database.models import Project
    from backend.services.revision_service import create_revision
    from backend.services.document_exporter import markdown_to_pdf

    db_path = tmp_path / "test_sync.db"
    engine = create_engine(f"sqlite:///{db_path}")
    TestingSession = sessionmaker(bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    try:
        db = TestingSession()
        project = Project(
            name="Live Sync Project",
            file_count=3,
            file_list="main.py,utils.py",
            status="completed",
            generated_documentation="# Original V1 Documentation\n\nInitial content.",
        )
        db.add(project)
        db.commit()
        db.refresh(project)

        # Version 1: Original
        rev1 = create_revision(project, db, "# Original V1 Documentation\n\nInitial content.", "GENERATE", "Version 1 Original")
        # Version 2: Font change to Century
        rev2 = create_revision(
            project,
            db,
            "<!-- DOC_THEME: {\"font_family\":\"Century Gothic, Century, sans-serif\"} -->\n\n# V2 Century Font\n\nContent in Century.",
            "STYLE_DOCUMENT",
            "Version 2 Century Font",
        )
        # Version 3: Light blue professional theme
        rev3 = create_revision(
            project,
            db,
            "<!-- DOC_THEME: {\"primary\":\"#0284c7\",\"heading_color\":\"#0369a1\",\"surface\":\"#f0f9ff\",\"font_family\":\"Century Gothic, Century, sans-serif\"} -->\n\n# V3 Light Blue Theme\n\nContent in Light Blue.",
            "STYLE_DOCUMENT",
            "Version 3 Light Blue Theme",
        )
        p_id = project.id
        r1_id, r2_id, r3_id = rev1.id, rev2.id, rev3.id
        db.close()

        client = TestClient(app)

        # 1. Fetch workspace: verify revisions order is descending version number V3, V2, V1
        ws_res = client.get(f"/api/projects/{p_id}/workspace")
        assert ws_res.status_code == 200
        ws = ws_res.json()
        assert len(ws["revisions"]) == 3
        assert ws["revisions"][0]["version_number"] == 3
        assert ws["revisions"][1]["version_number"] == 2
        assert ws["revisions"][2]["version_number"] == 1

        # 2. Verify V1 content has original text and no theme
        res_v1 = client.get(f"/api/projects/{p_id}/revisions/{r1_id}")
        assert res_v1.status_code == 200
        assert "# Original V1 Documentation" in res_v1.json()["content"]

        # 3. Verify V2 has Century font in its snapshot
        res_v2 = client.get(f"/api/projects/{p_id}/revisions/{r2_id}")
        assert res_v2.status_code == 200
        assert "Century" in res_v2.json()["content"]

        # 4. Verify V3 has light blue theme in its snapshot
        res_v3 = client.get(f"/api/projects/{p_id}/revisions/{r3_id}")
        assert res_v3.status_code == 200
        assert "#0284c7" in res_v3.json()["content"]

        # 5. PDF generation for each revision produces valid PDF bytes matching its theme
        pdf_v1 = markdown_to_pdf(res_v1.json()["content"], "Project V1")
        assert len(pdf_v1) > 100
        assert pdf_v1.startswith(b"%PDF")

        pdf_v3 = markdown_to_pdf(res_v3.json()["content"], "Project V3")
        assert len(pdf_v3) > 100
        assert pdf_v3.startswith(b"%PDF")

    finally:
        app.dependency_overrides.clear()


def test_ui_contract_has_gsap_lenis_and_bounded_dual_sparkles():
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    css = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")
    html = (root / "frontend" / "documentation.html").read_text(encoding="utf-8")
    js = (root / "frontend" / "js" / "documentation.js").read_text(encoding="utf-8")

    # GSAP and Lenis libraries included in documentation workspace
    assert "lenis.css" in html
    assert "gsap.min.js" in html
    assert "lenis.min.js" in html
    assert "initLenisScroll" in js
    assert "gsapSparkleTimeline" in js

    # Bounded SVGs preventing oversized white diamond regression
    assert 'width="38"' in html
    assert 'width="16"' in html
    assert "primarySparkGrad" in html
    assert "orbitSparkGrad" in html

    # Sticky viewport centering and frosted glass overlay in CSS
    assert "position: sticky" in css
    assert "top: 35vh" in css
    assert "backdrop-filter: blur(14px)" in css

    # Revision switching triggers animation
    assert "Switching to V" in js or "Switching to " in js


def test_direct_json_and_text_upload(monkeypatch):
    import json
    from fastapi.testclient import TestClient
    from backend.main import app
    from backend.services import doc_generator

    async def fake_generate(prompt, system="", **kwargs):
        return "# Crime Analysis Document\n\nVerified project evidence for crime pattern analysis and automated documentation."

    monkeypatch.setattr(doc_generator, "generate", fake_generate)

    with TestClient(app) as client:
        # 1. Direct JSON file upload
        json_content = json.dumps({"project": "Crime Analysis", "dataset": "records_2026.csv", "classes": 10}).encode("utf-8")
        resp = client.post(
            "/api/upload",
            data={"name": "Crime Analysis JSON"},
            files={"zip_file": ("crime_analysis.json", json_content, "application/json")}
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["file_count"] == 1
        assert "crime_analysis.json" in data["file_list"]
        project_id = data["id"]

        # 2. Document generation succeeds immediately
        gen_resp = client.post(f"/api/projects/{project_id}/generate?doc_type=README")
        assert gen_resp.status_code == 200
        gen_data = gen_resp.json()
        assert "Crime Analysis Document" in gen_data["generated_documentation"]

        # 3. Direct TXT file upload
        txt_content = b"Crime Analysis System specification and requirements overview.\nModule: Detection\nModule: Alerting\n"
        resp_txt = client.post(
            "/api/upload",
            data={"name": "Crime Analysis Text Spec"},
            files={"zip_file": ("spec.txt", txt_content, "text/plain")}
        )
        assert resp_txt.status_code == 200
        assert resp_txt.json()["file_count"] == 1


def test_centralized_transition_controller_and_blur_contracts():
    from pathlib import Path
    import re

    root = Path(__file__).resolve().parents[1]
    css = (root / "frontend" / "css" / "style.css").read_text(encoding="utf-8")
    html = (root / "frontend" / "documentation.html").read_text(encoding="utf-8")
    js = (root / "frontend" / "js" / "documentation.js").read_text(encoding="utf-8")

    # 1. Centralized Transition Controller and Lifecycle States
    assert "DocTransitionController" in js
    assert "TRANSITION_START" in js
    assert "LOADING_OR_EDITING" in js
    assert "CONTENT_READY" in js
    assert "TRANSITION_COMPLETE" in js

    # 2. Visual duration contracts
    # AI Editing duration must be 2000–3000ms
    ai_duration_match = re.search(r"AI_EDIT:\s*(\d+)", js)
    assert ai_duration_match is not None
    ai_duration = int(ai_duration_match.group(1))
    assert 2000 <= ai_duration <= 3000

    # Revision switching duration must be 400–700ms
    rev_duration_match = re.search(r"REVISION_SWITCH:\s*(\d+)", js)
    assert rev_duration_match is not None
    rev_duration = int(rev_duration_match.group(1))
    assert 400 <= rev_duration <= 700

    # 3. Visual blur styling contracts
    assert "preview-blur" in css
    assert "filter: blur(12px" in css or "filter: blur(" in css
    assert "doc-revision-switch-indicator" in html
    assert "mode-revision-switch" in css
    assert "mode-ai-edit" in css

    # 4. Centralized integration in revision switching and chat proposals
    assert "DocTransitionController.run" in js
    assert 'mode: "revision-switch"' in js
    assert 'mode: "ai-edit"' in js






