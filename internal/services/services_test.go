package services

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/olianate/memo/internal/archive"
	"github.com/olianate/memo/internal/attachments"
	"github.com/olianate/memo/internal/config"
	"github.com/olianate/memo/internal/domain"
	"github.com/olianate/memo/internal/memoedit"
	"github.com/olianate/memo/internal/notion"
	"github.com/olianate/memo/internal/notion/fake"
	"github.com/olianate/memo/internal/presence"
	"github.com/olianate/memo/internal/search"
	"github.com/olianate/memo/internal/stats"
	"github.com/olianate/memo/internal/store"
	syncengine "github.com/olianate/memo/internal/sync"
)

type testSecrets struct{ token string }

func (s *testSecrets) NotionToken(context.Context) (string, error) { return s.token, nil }
func (s *testSecrets) SetNotionToken(_ context.Context, t string) error {
	s.token = t
	return nil
}
func (s *testSecrets) ClearNotionToken(context.Context) error { s.token = ""; return nil }

type testHooks struct {
	hotkey      string
	login       bool
	opened      string
	mcpEnabled  bool
	mcpPort     int
	mcpRunning  bool
	mcpEndpoint string
	mcpErr      string
}

func (h *testHooks) ApplyHotkey(a string) error     { h.hotkey = a; return nil }
func (h *testHooks) ApplyStartAtLogin(v bool) error { h.login = v; return nil }
func (h *testHooks) OpenPath(p string) error        { h.opened = p; return nil }

func (h *testHooks) ApplyMCP(enabled bool, port int) error {
	h.mcpEnabled = enabled
	h.mcpPort = port
	h.mcpRunning = enabled
	if enabled {
		h.mcpEndpoint = fmt.Sprintf("http://127.0.0.1:%d/mcp", port)
	} else {
		h.mcpEndpoint = ""
	}
	return nil
}

func (h *testHooks) MCPStatus() (bool, string, string) {
	return h.mcpRunning, h.mcpEndpoint, h.mcpErr
}

type testEnv struct {
	store    *store.Store
	cfg      *config.Store
	memos    *MemoService
	tags     *TagService
	search   *SearchService
	stats    *StatsService
	settings *SettingsService
	sync     *SyncService
	engine   *syncengine.Service
	secrets  *testSecrets
	hooks    *testHooks
	dir      string
}

// useGateway swaps the Notion client behind the onboarding adapter.
func (e *testEnv) useGateway(gw notion.Gateway) {
	e.sync.link = archive.New(e.cfg, e.secrets, e.store,
		func(string) (notion.Gateway, error) { return gw, nil },
		e.engine.Wake, e.sync.emitStatus, e.sync.log,
	)
}

func newServiceEnv(t *testing.T) *testEnv {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "svc.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	_, _ = st.EnsureDevice(context.Background(), "dev-test")
	cfg := config.New(st)
	kc := &testSecrets{}
	att := attachments.New(st, cfg, dir)
	engine := syncengine.New(st, cfg, kc, att)
	engine.SetDeviceID("dev-test")
	hooks := &testHooks{}
	emit := func(string, any) {}
	keeper := presence.New(st, att, engine.Hydrate, nil, emit)
	engine.SetPresence(keeper)
	editor := memoedit.New(st, att, keeper, func(string) {})
	return &testEnv{
		store: st, cfg: cfg, dir: dir, secrets: kc, hooks: hooks, engine: engine,
		memos:    NewMemoService(st, att, emit, editor, keeper),
		tags:     NewTagService(st, emit),
		search:   NewSearchService(search.New(st)),
		stats:    NewStatsService(stats.New(st)),
		settings: NewSettingsService(st, cfg, dir, hooks, kc),
		sync:     NewSyncService(engine, cfg, st, kc, emit),
	}
}

func TestSettingsSubmitOnEnter(t *testing.T) {
	e := newServiceEnv(t)
	if !e.settings.Get().SubmitOnEnter {
		t.Fatal("default should submit on Enter")
	}
	if err := e.settings.SetSubmitOnEnter(false); err != nil {
		t.Fatal(err)
	}
	if e.settings.Get().SubmitOnEnter {
		t.Fatal("setting was not persisted")
	}
}

func TestMemoLifecycle(t *testing.T) {
	e := newServiceEnv(t)
	created, err := e.memos.Create("hello", []string{"work"})
	if err != nil {
		t.Fatal(err)
	}
	if created.Day == "" || created.Body != "hello" || len(created.Tags) != 1 {
		t.Fatalf("created = %+v", created)
	}
	list, err := e.memos.List(FilterDTO{})
	if err != nil || len(list) != 1 {
		t.Fatalf("list = %+v %v", list, err)
	}
	updated, err := e.memos.Update(created.ID, "edited", []string{"life"}, true)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Revision != 2 || updated.Body != "edited" || !updated.KeepLocal {
		t.Fatalf("updated = %+v", updated)
	}
	got, err := e.memos.Get(created.ID)
	if err != nil || got.Body != "edited" {
		t.Fatalf("get = %+v %v", got, err)
	}
	if err := e.memos.Delete(created.ID); err != nil {
		t.Fatal(err)
	}
	active, _ := e.memos.List(FilterDTO{})
	if len(active) != 0 {
		t.Fatalf("active = %d", len(active))
	}
	trash, _ := e.memos.List(FilterDTO{Deleted: "deleted"})
	if len(trash) != 1 {
		t.Fatalf("trash = %d", len(trash))
	}
	restored, err := e.memos.Restore(created.ID)
	if err != nil || restored.Deleted {
		t.Fatalf("restore = %+v %v", restored, err)
	}
	counts, _ := e.memos.Counts()
	if counts.Notes != 1 || counts.Tags != 1 || counts.Days != 1 {
		t.Fatalf("counts = %+v", counts)
	}
}

func TestPurgeMemoAndEmptyTrash(t *testing.T) {
	e := newServiceEnv(t)
	ctx := context.Background()
	first, _ := e.memos.Create("first", nil)
	second, _ := e.memos.Create("second", nil)
	if err := e.store.SetNotionPageID(ctx, first.ID, "page-first"); err != nil {
		t.Fatal(err)
	}
	if err := e.memos.Delete(first.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.memos.Delete(second.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.memos.Purge(first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.store.GetMemo(ctx, first.ID); err == nil {
		t.Fatal("purged memo still exists")
	}
	if item, _ := e.store.OutboxForMemo(ctx, first.ID); item != nil {
		t.Fatalf("outbox row survived purge: %+v", item)
	}
	purged, err := e.store.IsPagePurged(ctx, "page-first")
	if err != nil || !purged {
		t.Fatalf("page tombstone = %v, %v", purged, err)
	}

	if err := e.memos.Purge(second.ID); err != nil {
		t.Fatal(err)
	}
	// A live memo cannot be purged directly.
	third, _ := e.memos.Create("third", nil)
	if err := e.memos.Purge(third.ID); err == nil {
		t.Fatal("live memo was purged")
	}
	_ = e.memos.Delete(third.ID)

	count, err := e.memos.EmptyTrash()
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("emptied = %d", count)
	}
	if trash, _ := e.memos.List(FilterDTO{Deleted: "deleted"}); len(trash) != 0 {
		t.Fatalf("trash after empty = %d", len(trash))
	}
}

func TestPurgeExpiredTrash(t *testing.T) {
	e := newServiceEnv(t)
	ctx := context.Background()
	expired, _ := e.memos.Create("expired", nil)
	recent, _ := e.memos.Create("recent", nil)
	live, _ := e.memos.Create("live", nil)
	for _, memo := range []MemoDTO{expired, recent} {
		if err := e.memos.Delete(memo.ID); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := e.store.DB().ExecContext(ctx,
		`UPDATE memos SET deleted_at=? WHERE id=?`,
		time.Now().Add(-31*24*time.Hour).UnixMilli(), expired.ID); err != nil {
		t.Fatal(err)
	}
	purged, err := e.memos.purgeExpiredTrash(ctx, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if purged != 1 {
		t.Fatalf("purged = %d", purged)
	}
	if _, err := e.store.GetMemo(ctx, expired.ID); err == nil {
		t.Fatal("expired trash memo still exists")
	}
	if _, err := e.store.GetMemo(ctx, recent.ID); err != nil {
		t.Fatalf("recent trash memo was removed: %v", err)
	}
	if _, err := e.store.GetMemo(ctx, live.ID); err != nil {
		t.Fatalf("live memo was removed: %v", err)
	}
}

func testPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 40, 30))
	for y := 0; y < 30; y++ {
		for x := 0; x < 40; x++ {
			img.Set(x, y, color.RGBA{R: 20, G: 180, B: 90, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestAttachmentAddAppendsBlockAndRemove(t *testing.T) {
	e := newServiceEnv(t)
	memo, _ := e.memos.Create("with image", nil)
	encoded := base64.StdEncoding.EncodeToString(testPNG(t))
	att, err := e.memos.AddAttachmentBase64(memo.ID, "shot.png", "image/png", encoded)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := e.memos.Get(memo.ID)
	if len(got.Attachments) != 1 || got.Attachments[0].ID != att.ID {
		t.Fatalf("attachments = %+v", got.Attachments)
	}
	if !strings.Contains(got.Body, "attachment://"+att.ID) || !strings.HasPrefix(got.Body, "with image") {
		t.Fatalf("body = %q", got.Body)
	}
	thumb, err := e.memos.AttachmentThumb(att.ID)
	if err != nil || thumb == "" {
		t.Fatalf("thumb = %v", err)
	}
	if err := e.memos.RemoveAttachment(att.ID); err != nil {
		t.Fatal(err)
	}
	after, _ := e.memos.Get(memo.ID)
	if len(after.Attachments) != 0 || strings.Contains(after.Body, "attachment://") || !strings.HasPrefix(after.Body, "with image") {
		t.Fatalf("after remove = %+v", after)
	}
}

func TestBatchAttachmentsAreOneRevision(t *testing.T) {
	e := newServiceEnv(t)
	encoded := base64.StdEncoding.EncodeToString(testPNG(t))
	created, err := e.memos.CreateWithAttachments("two files", nil, []AttachmentPayload{
		{Name: "one.png", MIME: "image/png", Data: encoded},
		{Name: "two.txt", MIME: "text/plain", Data: base64.StdEncoding.EncodeToString([]byte("hello"))},
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.Revision != 1 || len(created.Attachments) != 2 {
		t.Fatalf("created = %+v", created)
	}
	added, err := e.memos.AddAttachments(created.ID, []AttachmentPayload{
		{Name: "three.txt", MIME: "text/plain", Data: base64.StdEncoding.EncodeToString([]byte("world"))},
		{Name: "four.txt", MIME: "text/plain", Data: base64.StdEncoding.EncodeToString([]byte("again"))},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(added) != 2 {
		t.Fatalf("added = %+v", added)
	}
	got, _ := e.memos.Get(created.ID)
	if got.Revision != 2 || len(got.Attachments) != 4 {
		t.Fatalf("after add = %+v", got)
	}
	if _, err := e.memos.AddAttachments(created.ID, []AttachmentPayload{{Name: "bad", Data: "not base64"}}); err == nil {
		t.Fatal("bad payload was accepted")
	}
}

func TestTagsRenameMergeAndSearch(t *testing.T) {
	e := newServiceEnv(t)
	first, _ := e.memos.Create("alpha work note", []string{"work", "job"})
	_, _ = e.memos.Create("beta life note", []string{"life"})
	tags, err := e.tags.List()
	if err != nil || len(tags) != 3 {
		t.Fatalf("tags = %+v %v", tags, err)
	}
	var work, job domain.Tag
	for _, tag := range tags {
		switch tag.Normalized {
		case "work":
			work = domain.Tag{ID: tag.ID, Name: tag.Name, NormalizedName: tag.Normalized}
		case "job":
			job = domain.Tag{ID: tag.ID, Name: tag.Name, NormalizedName: tag.Normalized}
		}
	}
	renamed, err := e.tags.Rename(work.ID, "工作")
	if err != nil || renamed.Name != "工作" {
		t.Fatalf("rename = %+v %v", renamed, err)
	}
	if err := e.tags.Merge(job.ID, work.ID); err != nil {
		t.Fatal(err)
	}
	memo, _ := e.memos.Get(first.ID)
	if len(memo.Tags) != 1 || memo.Tags[0].Name != "工作" {
		t.Fatalf("memo tags = %+v", memo.Tags)
	}
	results, err := e.search.Query("alpha", "", "", "")
	if err != nil || len(results) != 1 || results[0].Memo.ID != first.ID {
		t.Fatalf("search = %+v %v", results, err)
	}
	if results[0].Match != "alpha" {
		t.Fatalf("snippet = %+v", results[0])
	}
	suggest, _ := e.tags.Suggest("工")
	if len(suggest) != 1 {
		t.Fatalf("suggest = %+v", suggest)
	}
}

func TestSettingsApplyAndBackup(t *testing.T) {
	e := newServiceEnv(t)
	if err := e.settings.SetTheme("dark"); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.SetHotkey("CmdOrCtrl+Alt+Space"); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.SetStartAtLogin(true); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.SetRetention(90, true); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.SetRetention(12, false); err == nil {
		t.Fatal("invalid retention accepted")
	}
	if err := e.settings.SetMCP(true, 8765); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.SetMCP(true, 80); err == nil {
		t.Fatal("invalid MCP port accepted")
	}
	mcp := e.settings.Get()
	if !mcp.MCPEnabled || mcp.MCPPort != 8765 || !mcp.MCPRunning || mcp.MCPEndpoint != "http://127.0.0.1:8765/mcp" {
		t.Fatalf("mcp settings = %+v", mcp)
	}
	if err := e.settings.SetMCP(false, 8765); err != nil {
		t.Fatal(err)
	}
	if mcp = e.settings.Get(); mcp.MCPEnabled || mcp.MCPRunning {
		t.Fatalf("mcp did not stop: %+v", mcp)
	}
	if err := e.settings.SetSyncProxy("manual", "socks5://127.0.0.1:1080"); err != nil {
		t.Fatal(err)
	}
	if proxy := e.settings.Get(); proxy.SyncProxyMode != "manual" || proxy.SyncProxyURL != "socks5://127.0.0.1:1080" {
		t.Fatalf("proxy settings = %+v", proxy)
	}
	if err := e.settings.SetSyncProxy("manual", "ftp://127.0.0.1:21"); err == nil {
		t.Fatal("invalid proxy scheme accepted")
	}
	got := e.settings.Get()
	if got.Theme != "dark" || got.Hotkey != "CmdOrCtrl+Alt+Space" || !got.StartAtLogin || got.RetentionDays != 90 || !got.ImmediateEviction {
		t.Fatalf("settings = %+v", got)
	}
	if e.hooks.hotkey != "CmdOrCtrl+Alt+Space" || !e.hooks.login {
		t.Fatalf("hooks = %+v", e.hooks)
	}
	_, _ = e.memos.Create("backup me", nil)
	backup, err := e.settings.ExportBackup()
	if err != nil {
		t.Fatal(err)
	}
	if backup.Path == "" || backup.Bytes == 0 {
		t.Fatalf("backup = %+v", backup)
	}
	if err := e.settings.RebuildIndex(); err != nil {
		t.Fatal(err)
	}
	if err := e.settings.CompleteOnboarding(); err != nil {
		t.Fatal(err)
	}
	if !e.settings.Get().Onboarded {
		t.Fatal("onboarding flag not set")
	}
	if logs, err := e.settings.ExportLogs(); err != nil || logs == "" {
		t.Fatalf("logs = %q %v", logs, err)
	}
	e.secrets.token = "tok"
	if err := e.settings.DeleteLocalData(); err != nil {
		t.Fatal(err)
	}
	if e.secrets.token != "" {
		t.Fatal("wipe did not clear the keychain token")
	}
	if list, _ := e.memos.List(FilterDTO{}); len(list) != 0 {
		t.Fatalf("wipe left memos: %d", len(list))
	}
	if e.cfg.Bool(context.Background(), config.KeyNotionConfigured) {
		t.Fatal("wipe left Notion configured")
	}
}

func TestSettingsReportErrorRedactsSecrets(t *testing.T) {
	e := newServiceEnv(t)
	const token = "ntn_1234567890abcdefSECRET"
	if err := e.settings.ReportError(ErrorReport{
		Source:  "onboarding/preview",
		Message: "无法预览数据库 token=" + token,
		Stack:   "Error: boom\nAuthorization: Bearer " + token,
		Context: `{"step":"parent","url":"https://www.notion.so/?token=` + token + `"}`,
	}); err != nil {
		t.Fatal(err)
	}
	errors, err := e.settings.RecentErrors()
	if err != nil {
		t.Fatal(err)
	}
	if len(errors) != 1 {
		t.Fatalf("errors = %+v", errors)
	}
	got := errors[0]
	if got.Level != "error" || got.Event != "ui:onboarding_preview" {
		t.Fatalf("entry = %+v", got)
	}
	if strings.Contains(got.Message, token) || strings.Contains(got.Message, "ntn_") {
		t.Fatalf("token leaked into the log: %s", got.Message)
	}
	if !strings.Contains(got.Message, "context:") || !strings.Contains(got.Message, "stack:") {
		t.Fatalf("diagnostic detail missing: %s", got.Message)
	}
	path, err := e.settings.ExportLogs()
	if err != nil {
		t.Fatal(err)
	}
	errorLog := filepath.Join(filepath.Dir(path), "errors.log")
	content, err := os.ReadFile(errorLog)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(content, []byte("ui:onboarding_preview")) || bytes.Contains(content, []byte("ntn_")) {
		t.Fatalf("errors.log = %s", content)
	}
}

func TestSyncResolveArchiveTargetAcceptsLinks(t *testing.T) {
	e := newServiceEnv(t)
	gw := fake.New()
	const id = "0123456789abcdef0123456789abcdef"
	gw.SeedPage(notion.Page{
		ID:  id,
		URL: "https://www.notion.so/archive-" + id,
		Properties: map[string]notion.PropertyValue{
			notion.TitlePropertyName: {Type: "title", Title: []notion.RichText{{Type: "text", Text: &notion.TextContent{Content: "memo archive"}}}},
		},
	}, nil)
	const dsID = "abcdef0123456789abcdef0123456789"
	gw.SeedDataSource(notion.DataSource{
		ID:         dsID,
		DatabaseID: "11112222333344445555666677778888",
		Title:      "shared memo database",
		PropertyTypes: map[string]string{
			notion.TitlePropertyName: "title",
		},
	})
	e.useGateway(gw)

	target, err := e.sync.ResolveArchiveTarget("tok", "https://www.notion.so/archive-0123456789abcdef0123456789abcdef?pvs=4")
	if err != nil {
		t.Fatal(err)
	}
	if target.Kind != "page" || target.ID != id || target.Title != "memo archive" {
		t.Fatalf("page target = %+v", target)
	}

	db, err := e.sync.ResolveArchiveTarget("tok", "https://www.notion.so/shared-"+dsID)
	if err != nil {
		t.Fatal(err)
	}
	if db.Kind != "database" || db.ID != dsID || db.Title != "shared memo database" {
		t.Fatalf("database target = %+v", db)
	}

	const rowID = "fedcba9876543210fedcba9876543210"
	gw.SeedPage(notion.Page{
		ID:     rowID,
		Parent: notion.Parent{Type: "data_source_id"},
		Properties: map[string]notion.PropertyValue{
			notion.TitlePropertyName: {Type: "title", Title: []notion.RichText{{Type: "text", Text: &notion.TextContent{Content: "a row"}}}},
		},
	}, nil)
	if _, err := e.sync.ResolveArchiveTarget("tok", rowID); err == nil {
		t.Fatal("database row accepted as an archive target")
	}
}

func TestStatsDashboardBoundary(t *testing.T) {
	e := newServiceEnv(t)
	_, _ = e.memos.Create("hello 世界", []string{"work"})
	month := time.Now().Format("2006-01")
	dashboard, err := e.stats.Dashboard(month)
	if err != nil {
		t.Fatal(err)
	}
	if dashboard.Totals.Notes != 1 || dashboard.Month != month {
		t.Fatalf("dashboard = %+v", dashboard)
	}
}

func TestSyncConnectWithFakeWorkspace(t *testing.T) {
	e := newServiceEnv(t)
	gw := fake.New()
	const parentID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	gw.SeedPage(notion.Page{
		ID:  parentID,
		URL: "https://notion.so/archive",
		Properties: map[string]notion.PropertyValue{
			notion.TitlePropertyName: {Type: "title", Title: []notion.RichText{{Type: "text", Text: &notion.TextContent{Content: "Archive"}}}},
		},
	}, nil)
	gw.SeedDataSource(notion.DataSource{
		ID: "abcdef0123456789abcdef0123456789", DatabaseID: "11112222333344445555666677778888",
		Title: "Shared database", PropertyTypes: map[string]string{notion.TitlePropertyName: "title"},
	})
	e.useGateway(gw)
	if _, err := e.memos.Create("local first", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := e.sync.ValidateToken("tok"); err != nil {
		t.Fatal(err)
	}
	pages, err := e.sync.ParentPages("tok", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(pages.Pages) != 1 || pages.Pages[0].ID != parentID {
		t.Fatalf("pages = %+v", pages)
	}
	if len(pages.Databases) != 1 || pages.Databases[0].Title != "Shared database" {
		t.Fatalf("databases = %+v", pages.Databases)
	}
	result, err := e.sync.Connect(ConnectRequest{Token: "tok", Kind: "page", TargetID: parentID, DatabaseName: "我的备忘"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Workspace.Name != "Test Workspace" || result.DataSourceID == "" || result.TitleProperty == "" {
		t.Fatalf("connect = %+v", result)
	}
	if !result.CreatedDatabase || result.DatabaseTitle != "我的备忘" {
		t.Fatalf("created database = %+v", result)
	}
	if e.secrets.token != "tok" {
		t.Fatal("token not stored in the keychain fake")
	}
	if !e.cfg.Bool(context.Background(), config.KeySyncEnabled) {
		t.Fatal("sync not enabled")
	}
	if _, ok, _ := e.store.Setting(context.Background(), config.KeyNotionDataSourceID); !ok {
		t.Fatal("data source not stored")
	}
	if err := e.sync.Disconnect(); err != nil {
		t.Fatal(err)
	}
	if e.secrets.token != "" || e.cfg.Bool(context.Background(), config.KeyNotionConfigured) {
		t.Fatal("disconnect did not clear state")
	}
	// Local notes survive disconnect.
	if list, _ := e.memos.List(FilterDTO{}); len(list) != 1 {
		t.Fatalf("local notes = %d", len(list))
	}
}

func TestSyncConnectUsesSharedDatabase(t *testing.T) {
	e := newServiceEnv(t)
	gw := fake.New()
	const dsID = "abcdef0123456789abcdef0123456789"
	gw.SeedDataSource(notion.DataSource{
		ID:            dsID,
		DatabaseID:    "11112222333344445555666677778888",
		Title:         "已有 memo 数据库",
		PropertyTypes: map[string]string{notion.TitlePropertyName: "title"},
	})
	e.useGateway(gw)

	list, err := e.sync.ParentPages("tok", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Databases) != 1 || list.Databases[0].ID != dsID || list.Databases[0].Title != "已有 memo 数据库" {
		t.Fatalf("databases = %+v", list.Databases)
	}
	if gw.CallsOf("CreateMemoDatabase") != 0 {
		t.Fatal("database search created a database")
	}

	preview, err := e.sync.PreviewArchiveDatabase("tok", dsID)
	if err != nil {
		t.Fatal(err)
	}
	if preview.TitleProperty != notion.TitlePropertyName || len(preview.Conflicts) != 0 || len(preview.MissingProperties) == 0 {
		t.Fatalf("preview = %+v", preview)
	}
	foundMemoID := false
	for _, prop := range preview.MissingProperties {
		if prop.Name == notion.PropMemoID {
			foundMemoID = true
		}
	}
	if !foundMemoID {
		t.Fatalf("Memo ID missing from preview: %+v", preview.MissingProperties)
	}
	if gw.CallsOf("UpdateDataSourceSchema") != 0 {
		t.Fatal("preview changed the schema")
	}

	if _, err := e.sync.Connect(ConnectRequest{Token: "tok", Kind: "database", TargetID: dsID}); err == nil {
		t.Fatal("connect changed the schema without confirmation")
	}
	if gw.CallsOf("UpdateDataSourceSchema") != 0 || e.secrets.token != "" {
		t.Fatal("unconfirmed connect modified state")
	}

	result, err := e.sync.Connect(ConnectRequest{
		Token: "tok", Kind: "database", TargetID: dsID, ConfirmSchemaChanges: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.CreatedDatabase {
		t.Fatal("existing database reported as created")
	}
	if result.DataSourceID != dsID || result.DatabaseTitle != "已有 memo 数据库" || result.TitleProperty != notion.TitlePropertyName {
		t.Fatalf("connect = %+v", result)
	}
	if gw.CallsOf("CreateMemoDatabase") != 0 {
		t.Fatal("connect created a database instead of using the shared one")
	}
	if gw.CallsOf("UpdateDataSourceSchema") != 1 {
		t.Fatalf("schema updates = %d", gw.CallsOf("UpdateDataSourceSchema"))
	}
	ds := gw.DataSources[dsID]
	if ds.PropertyTypes[notion.PropMemoID] != "rich_text" || ds.PropertyTypes[notion.PropTags] != "multi_select" {
		t.Fatalf("schema not completed: %+v", ds.PropertyTypes)
	}
	if e.cfg.Get(context.Background(), config.KeyNotionDataSourceID) != dsID {
		t.Fatal("data source not stored")
	}
	if e.secrets.token != "tok" {
		t.Fatal("token not stored in the keychain fake")
	}
}

func TestSyncConnectSharedDatabaseRejectsTypeConflict(t *testing.T) {
	e := newServiceEnv(t)
	gw := fake.New()
	const dsID = "abcdef0123456789abcdef0123456789"
	gw.SeedDataSource(notion.DataSource{
		ID:         dsID,
		DatabaseID: "11112222333344445555666677778888",
		Title:      "冲突数据库",
		PropertyTypes: map[string]string{
			notion.TitlePropertyName: "title",
			notion.PropTags:          "rich_text",
		},
	})
	e.useGateway(gw)
	preview, err := e.sync.PreviewArchiveDatabase("tok", dsID)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Conflicts) != 1 || preview.Conflicts[0].Name != notion.PropTags {
		t.Fatalf("conflicts = %+v", preview.Conflicts)
	}
	if _, err := e.sync.Connect(ConnectRequest{
		Token: "tok", Kind: "database", TargetID: dsID, ConfirmSchemaChanges: true,
	}); err == nil {
		t.Fatal("type conflict was not reported")
	}
	if e.cfg.Bool(context.Background(), config.KeyNotionConfigured) {
		t.Fatal("failed connect marked Notion configured")
	}
}

func TestSyncConnectReadySharedDatabaseNeedsNoConfirmation(t *testing.T) {
	e := newServiceEnv(t)
	gw := fake.New()
	const dsID = "abcdef0123456789abcdef0123456789"
	propertyTypes := map[string]string{notion.TitlePropertyName: "title"}
	for name, schema := range notion.AppSchema(notion.TitlePropertyName) {
		propertyTypes[name] = notion.PropertyTypeName(schema)
	}
	gw.SeedDataSource(notion.DataSource{
		ID: dsID, DatabaseID: "11112222333344445555666677778888",
		Title: "完整数据库", PropertyTypes: propertyTypes,
	})
	e.useGateway(gw)
	preview, err := e.sync.PreviewArchiveDatabase("tok", dsID)
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.MissingProperties) != 0 || len(preview.Conflicts) != 0 {
		t.Fatalf("preview = %+v", preview)
	}
	// Regression: nil slices marshal to JSON null, which crashed the onboarding
	// screen when a shared database already had every memo property.
	if preview.MissingProperties == nil || preview.Conflicts == nil {
		t.Fatalf("preview returned nil slices: %+v", preview)
	}
	raw, err := json.Marshal(preview)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(raw, []byte(`"missing_properties":[]`)) || !bytes.Contains(raw, []byte(`"conflicts":[]`)) {
		t.Fatalf("preview JSON uses null arrays: %s", raw)
	}
	if _, err := e.sync.Connect(ConnectRequest{Token: "tok", Kind: "database", TargetID: dsID}); err != nil {
		t.Fatal(err)
	}
	if gw.CallsOf("UpdateDataSourceSchema") != 0 {
		t.Fatal("ready database was patched")
	}
}
