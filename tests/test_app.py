"""Browser tests, in a headless Chromium with a fake clock.

uv run --no-project --with pytest --with playwright pytest tests
"""

import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
A = {"name": "A", "mode": "time", "seconds": 5}
B = {"name": "B", "mode": "time", "seconds": 5}
REPS = {"name": "R", "mode": "reps", "reps": 8}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture
def server():
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield httpd
    httpd.shutdown()
    httpd.server_close()


@pytest.fixture(scope="session")
def browser():
    # CHROMIUM lets an already installed build be used instead of `playwright install`.
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        yield b
        b.close()


@pytest.fixture
def context(browser):
    c = browser.new_context(viewport={"width": 390, "height": 800})
    yield c
    c.close()


@pytest.fixture
def page(context, server):
    p = context.new_page()
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.clock.install(time=1_800_000_000)
    p.goto(f"http://localhost:{server.server_port}/")
    p.clock.pause_at(1_800_000_100)
    yield p
    assert p.errors == []


def plan(*exercises, name="P", prepare=0, rest=0, rounds=1):
    return {"name": name, "prepare": prepare, "rest": rest, "rounds": rounds, "exercises": list(exercises)}


def start(page, p):
    page.evaluate("p => startWorkout(p)", p)


def state(page):
    return page.evaluate("[planIndex, remaining, paused]")


def add(page, name):
    page.fill("#ex-name", name)
    page.click("#btn-add-exercise")


def names(page):
    return page.evaluate("loadCatalog().map(e => e.name)")


def test_abandoned_catalog_edit_does_not_replace_the_entry(page):
    page.click("[data-tab=catalogo]")
    add(page, "A")
    add(page, "B")
    page.locator("#catalog").get_by_text("editar").first.click()
    page.click("[data-tab=treino]")
    page.click("[data-tab=catalogo]")
    assert page.input_value("#ex-name") == ""
    add(page, "C")
    assert names(page) == ["A", "B", "C"]


def test_catalog_edit_renames_but_never_onto_another_entry(page):
    page.click("[data-tab=catalogo]")
    add(page, "A")
    add(page, "B")
    page.locator("#catalog").get_by_text("editar").first.click()
    add(page, "B")
    assert names(page) == ["A", "B"]
    add(page, "A2")
    assert names(page) == ["A2", "B"]
    assert page.locator("#btn-cancel-edit").is_hidden()


def test_timer_catches_up_after_a_frozen_background(page):
    start(page, plan(A, B, rest=10, rounds=2))
    page.clock.set_fixed_time((page.evaluate("workoutStartTime") + 17_000) / 1000)  # clock moves, no timer fires
    page.evaluate("tick()")
    assert state(page) == [2, 3, False]  # 5 s work + 10 s rest + 2 s of B


def test_workout_ending_in_the_background_logs_its_real_duration(page):
    start(page, plan(A, B))
    page.clock.set_fixed_time((page.evaluate("workoutStartTime") + 3_600_000) / 1000)
    page.evaluate("tick()")
    assert page.evaluate("loadHistory().map(h => [h.planName, h.durationSeconds])") == [["P", 10]]
    assert page.locator("#screen-done").is_visible()


def test_step_after_concluido_lasts_its_full_time(page):
    start(page, plan(REPS, A))
    page.clock.run_for(900)
    page.click("#btn-done")
    page.clock.run_for(900)
    assert state(page) == [1, 5, False]
    page.clock.run_for(200)
    assert state(page) == [1, 4, False]


def test_pause_holds_the_time_and_does_not_leak_past_repetitions(page):
    start(page, plan(A, REPS, B))
    page.clock.run_for(1500)
    page.click("#btn-pause")
    page.clock.run_for(60_000)
    assert state(page) == [0, 4, True]
    page.click("#btn-pause")
    page.clock.run_for(400)
    assert state(page) == [0, 4, False]
    page.clock.run_for(200)
    assert state(page) == [0, 3, False]
    page.click("#btn-pause")
    page.click("#btn-skip")
    page.click("#btn-done")
    assert state(page) == [2, 5, False]


def test_pause_button_shows_one_icon(page):
    start(page, plan(A))
    icons = page.locator("#icon-pause"), page.locator("#icon-play")
    assert [i.is_visible() for i in icons] == [True, False]
    page.click("#btn-pause")
    assert [i.is_visible() for i in icons] == [False, True]


def test_changing_only_the_rest_counts_as_unsaved_and_survives_reload(page):
    page.evaluate("p => { savePresets([p]); applyPreset(p); }", plan(A))
    assert page.evaluate("draftUnsaved()") is False
    page.click("[data-tab=plano]")
    page.fill("#rest", "45")
    page.reload()
    assert page.input_value("#rest") == "45"
    page.click("[data-tab=treino]")
    assert page.locator("#draft-card .plan-card").is_visible()


def test_starting_a_saved_plan_keeps_the_draft(page):
    page.evaluate("p => { savePresets([p]); renderPresets(); }", plan(A))
    page.evaluate("p => applyPreset(p)", plan(B, name="Rascunho"))
    page.locator("#presets .plan-card").get_by_text("Começar").click()
    assert page.evaluate("[currentCfg.name, currentDraft().name]") == ["P", "Rascunho"]


def test_out_of_range_numbers_are_limited(page):
    page.click("[data-tab=plano]")
    for field, value in (("#prepare", "-3"), ("#rest", "1.5"), ("#rounds", "100000")):
        page.fill(field, value)
    draft = page.evaluate("currentDraft()")
    assert (draft["prepare"], draft["rest"], draft["rounds"]) == (0, 2, 99)


def test_plan_deletion_asks_first(page):
    page.evaluate("p => { savePresets([p]); renderPresets(); }", plan(A))
    page.once("dialog", lambda d: d.dismiss())
    page.locator("#presets .del").click()
    assert page.evaluate("loadPresets().length") == 1


def test_export_then_import_on_a_new_origin(page, browser, server, tmp_path):
    page.evaluate("p => { savePresets([p]); saveCatalog(p.exercises); }", plan(A, REPS))
    start(page, plan(A))
    page.clock.run_for(6000)
    page.evaluate("showScreen('setup')")
    page.click("[data-tab=historico]")
    with page.expect_download() as info:
        page.click("#btn-export")
    backup = tmp_path / "copia.json"
    info.value.save_as(backup)

    other = browser.new_context()
    new = other.new_page()
    messages = []
    new.on("dialog", lambda d: (messages.append(d.message), d.accept()))
    new.goto(f"http://127.0.0.1:{server.server_port}/")
    new.click("[data-tab=historico]")
    for expected in ("1 planos, 2 exercícios, 1 treinos", "0 planos, 0 exercícios, 0 treinos"):
        with new.expect_event("dialog"):
            new.set_input_files("#import-file", backup)
        assert expected in messages[-1]
    read = "[loadPresets(), loadCatalog(), loadHistory()]"
    assert new.evaluate(read) == page.evaluate(read)
    other.close()


def test_import_never_overwrites_and_skips_broken_items(page):
    page.evaluate("p => savePresets([p])", plan(A))
    data = {
        "app": "treino-timer",
        "version": 1,
        "presets": [plan(B), {"name": "sem exercícios"}, plan(A, {"name": "x", "seconds": -1}, name="mau")],
        "history": [{"date": "ontem"}],
    }
    result = page.evaluate("d => importBackup(d)", data)
    assert result == {"presets": 1, "catalog": 0, "history": 0, "skipped": 3}
    assert page.evaluate("loadPresets().map(p => p.name)") == ["P", "P (importado)"]
    assert page.evaluate("d => importBackup(d)", data)["presets"] == 0


def test_import_rejects_other_files(page):
    for data in (None, [], {"app": "outra"}):
        assert page.evaluate("d => { try { importBackup(d); return false; } catch { return true; } }", data)


def test_import_changes_nothing_when_storage_is_full(page):
    page.evaluate("p => savePresets([p])", plan(A))
    failed = page.evaluate(
        """d => {
          const real = Storage.prototype.setItem;
          let calls = 0;
          Storage.prototype.setItem = function (k, v) {
            if (++calls === 2) throw new DOMException('full', 'QuotaExceededError');
            real.call(this, k, v);
          };
          try { importBackup(d); return false; } catch { return true; }
          finally { Storage.prototype.setItem = real; }
        }""",
        {"app": "treino-timer", "version": 1, "presets": [plan(B, name="Q")], "catalog": [A]},
    )
    assert failed
    assert page.evaluate("[loadPresets().map(p => p.name), loadCatalog()]") == [["P"], []]


def test_offline_with_own_fonts_and_other_caches_left_alone(context, server):
    page = context.new_page()
    urls = []
    context.on("request", lambda r: urls.append(r.url))
    base = f"http://localhost:{server.server_port}/"
    page.goto(base + "manifest.json")
    page.evaluate("Promise.all([caches.open('outra-app'), caches.open('treino-timer-v9')])")
    page.goto(base)
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.wait_for_function("caches.keys().then(k => !k.includes('treino-timer-v9'))")
    assert sorted(page.evaluate("caches.keys()")) == ["outra-app", "treino-timer-v10"]
    assert all(u.startswith((base, "blob:")) for u in urls)

    server.shutdown()
    server.server_close()
    page.goto(base + "?origem=atalho")
    assert page.title() == "Treino Timer"
    loaded = page.evaluate(
        "Promise.all(['600 16px \"Barlow Condensed\"', '500 16px Manrope', '600 16px Fraunces']"
        ".map(f => document.fonts.load(f))).then(r => r.map(x => x.length))"
    )
    assert loaded == [1, 1, 1]


def test_precache_lists_every_file_the_page_uses():
    worker = (ROOT / "service-worker.js").read_text()
    manifest = json.loads((ROOT / "manifest.json").read_text())
    files = [f"fonts/{p.name}" for p in (ROOT / "fonts").glob("*.woff2")] + [i["src"] for i in manifest["icons"]]
    assert [f for f in files if f"'./{f}'" not in worker] == []
