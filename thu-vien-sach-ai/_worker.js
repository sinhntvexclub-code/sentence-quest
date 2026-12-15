// Thư viện sách AI — bản online Cloudflare Pages (advanced mode _worker.js).
// Học sinh đọc không cần đăng nhập; quản trị viên đăng nhập để thêm/sửa/xóa
// sách bằng đường link. Dữ liệu lưu ở D1 (binding DB), cùng giao thức
// POST /actions {action, args} -> {data} như bản trong Muse, nên dùng
// chung một giao diện. Mật khẩu quản trị lưu dạng băm SHA-256 kèm muối,
// thầy tự đặt ở lần đăng nhập quản trị đầu tiên trên bản online.

const ADMIN_USERNAME = "admin";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

// Bộ 10 tập sẵn có, gắn link nội bộ tới bản tương tác đóng gói trong thư viện.
const SEED_BOOKS = [
  { title: "Pi ơi, cứu tớ!", seriesLabel: "Tập 1 · Miền 3", topic: "Kỹ thuật prompt", description: "Minh học cách viết câu lệnh rõ ràng để Pi hiểu đúng ý và giúp đỡ kịp lúc.", color: "#B3402A", sortOrder: 1, url: "../truyen-tranh-ai-or-behind-mien-3/" },
  { title: "Pi vẽ tranh cùng Minh", seriesLabel: "Tập 2 · Miền 1", topic: "Phương pháp và mô hình Gen AI", description: "Khám phá cách Gen AI tạo tranh, tạo chữ và vì sao mỗi mô hình lại có thế mạnh riêng.", color: "#0E7C7B", sortOrder: 2, url: "../truyen-tranh-ai-or-behind-mien-1/" },
  { title: "Câu lệnh thần kỳ", seriesLabel: "Tập 3 · Miền 2", topic: "Kỹ thuật prompt nâng cao", description: "Nâng cấp câu lệnh với vai trò, ngữ cảnh và ví dụ để nhận kết quả sắc bén hơn.", color: "#6C4AB0", sortOrder: 3, url: "../truyen-tranh-ai-or-behind-mien-2/" },
  { title: "Bức ảnh không có thật", seriesLabel: "Tập 4 · Miền 4", topic: "Đạo đức, pháp lý, tác động xã hội", description: "Nhận diện nội dung do AI tạo và dùng AI có trách nhiệm, đúng pháp luật.", color: "#3D348B", sortOrder: 4, url: "../truyen-tranh-ai-or-behind-mien-4/" },
  { title: "Vào phòng thi Gmetrix không lạc", seriesLabel: "Kỹ năng · Gmetrix", topic: "Hướng dẫn sử dụng Gmetrix", description: "Mười bước vào phòng thi Gmetrix và bản đồ đề các vòng từ cơ sở đến Quốc gia.", color: "#0F766E", sortOrder: 5, url: "https://thu-vien-sach-ai.pages.dev/huong-dan-gmetrix.html" },
  { title: "Bí kíp phòng thi", seriesLabel: "Kỹ năng 1", topic: "Kỹ năng làm bài Gmetrix", description: "Chiến thuật đọc đề, phân bổ thời gian và giữ bình tĩnh trong phòng thi Gmetrix.", color: "#2E7D4F", sortOrder: 6, url: "../bi-kip-phong-thi-ky-nang-1/" },
  { title: "Pi nói tiếng Anh", seriesLabel: "Kỹ năng 2", topic: "Tiếng Anh AI", description: "Từ vựng và mẫu câu tiếng Anh thường gặp trong các bài thi về AI.", color: "#D97706", sortOrder: 7, url: "../pi-noi-tieng-anh-ky-nang-2/" },
  { title: "Xưởng AI của Pi", seriesLabel: "Kỹ năng 3", topic: "Thực hành công cụ và kỹ năng số", description: "Thực hành các công cụ AI và kỹ năng số cần thiết để tự tin làm bài.", color: "#1D7FB8", sortOrder: 8, url: "../xuong-ai-cua-pi-ky-nang-3/" },
  { title: "Tin này thật không, Pi?", seriesLabel: "Kỹ năng 4", topic: "Kiểm chứng thông tin", description: "Kiểm chứng nguồn tin, phát hiện thông tin sai lệch trước khi chia sẻ.", color: "#B8326B", sortOrder: 9, url: "../tin-nay-that-khong-pi-ky-nang-4/" },
  { title: "180 phút cùng Pi!", seriesLabel: "Kỹ năng 5", topic: "Dự án nhóm và thuyết trình", description: "Làm việc nhóm, xây dựng dự án và thuyết trình thuyết phục trong thời gian giới hạn.", color: "#96690F", sortOrder: 10, url: "../180-phut-cung-pi-ky-nang-5/" },
  { title: "Không ai bị bỏ lại, Pi nhỉ?", seriesLabel: "Kỹ năng 6", topic: "Tâm lý thi và kỷ luật đội", description: "Giữ tinh thần, kỷ luật đội và cùng nhau về đích trong mùa thi.", color: "#5B7553", sortOrder: 11, url: "../khong-ai-bi-bo-lai-pi-nhi-ky-nang-6/" },
];

const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    series_label TEXT NOT NULL DEFAULT '',
    topic TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#12355B',
    url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`,
];

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  for (const sql of SCHEMA_SQL) await db.prepare(sql).run();
  schemaReady = true;
}

async function getSetting(db, key) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}

async function setSetting(db, key, value) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}

async function ensureSeeded(db) {
  await ensureSchema(db);
  if ((await getSetting(db, "seeded_books_v1")) === null) {
    const existing = await db.prepare("SELECT id FROM books LIMIT 1").first();
    if (!existing) {
      const now = Date.now();
      const stmt = db.prepare(
        "INSERT INTO books (title, series_label, topic, description, color, url, sort_order, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
      );
      await db.batch(
        SEED_BOOKS.map((b) =>
          stmt.bind(b.title, b.seriesLabel, b.topic, b.description, b.color, b.url, b.sortOrder, now, now),
        ),
      );
    }
    await setSetting(db, "seeded_books_v1", "1");
    await setSetting(db, "seeded_book_links_v1", "1");
  }
  if ((await getSetting(db, "seeded_gmetrix_v1")) === null) {
    const g = SEED_BOOKS.find((b) => b.seriesLabel === "Kỹ năng · Gmetrix");
    const existing = await db.prepare("SELECT id FROM books WHERE title = ?").bind(g.title).first();
    if (!existing) {
      const now = Date.now();
      await db.prepare("UPDATE books SET sort_order = sort_order + 1 WHERE sort_order >= 5").run();
      await db
        .prepare(
          "INSERT INTO books (title, series_label, topic, description, color, url, sort_order, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(g.title, g.seriesLabel, g.topic, g.description, g.color, g.url, g.sortOrder, now, now)
        .run();
    }
    await setSetting(db, "seeded_gmetrix_v1", "1");
  }
}

function toBook(row) {
  return {
    id: row.id,
    title: row.title,
    seriesLabel: row.series_label,
    topic: row.topic,
    description: row.description,
    color: row.color,
    url: row.url,
    sortOrder: row.sort_order,
    visible: row.visible === 1,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function adminPasswordState(db) {
  const salt = await getSetting(db, "admin_salt");
  const hash = await getSetting(db, "admin_password_hash");
  if (!salt || !hash) return null;
  return { salt, hash };
}

async function checkPassword(db, password) {
  const state = await adminPasswordState(db);
  if (!state) return false;
  return (await sha256Hex(`${state.salt}:${password}`)) === state.hash;
}

async function createSession(db) {
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  await db
    .prepare("INSERT INTO admin_sessions (token, expires_at) VALUES (?, ?)")
    .bind(token, Date.now() + SESSION_MS)
    .run();
  return token;
}

async function isAdmin(db, token) {
  if (!token || typeof token !== "string") return false;
  const row = await db
    .prepare("SELECT expires_at FROM admin_sessions WHERE token = ?")
    .bind(token)
    .first();
  if (!row) return false;
  if (row.expires_at <= Date.now()) {
    await db.prepare("DELETE FROM admin_sessions WHERE token = ?").bind(token).run();
    return false;
  }
  return true;
}

function validateUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return { url: null, error: null };
  if (/^(\.\.\/|\/spaces\/v2\/)[a-z0-9-]+\/?$/.test(value)) return { url: value, error: null };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { url: null, error: "Đường link chưa hợp lệ. Hãy dán link đầy đủ bắt đầu bằng https:// hoặc http://" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { url: null, error: "Đường link phải bắt đầu bằng https:// hoặc http://" };
  }
  if (!parsed.hostname.includes(".")) {
    return { url: null, error: "Đường link chưa hợp lệ, thiếu tên miền." };
  }
  return { url: parsed.toString(), error: null };
}

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const SESSION_EXPIRED = "Phiên đăng nhập đã hết hạn. Thầy đăng nhập lại nhé.";

const actions = {
  async listBooks(db, args) {
    await ensureSeeded(db);
    const admin = await isAdmin(db, args.token);
    const { results } = await db
      .prepare("SELECT * FROM books ORDER BY sort_order ASC, id ASC")
      .all();
    const rows = admin ? results : results.filter((r) => r.visible === 1);
    return {
      books: rows.map(toBook),
      isAdmin: admin,
      adminSetupRequired: (await adminPasswordState(db)) === null,
    };
  },

  async seedBooks(db) {
    await ensureSeeded(db);
    const row = await db.prepare("SELECT COUNT(*) AS n FROM books").first();
    return { ok: true, total: row ? row.n : 0 };
  },

  async login(db, args) {
    await ensureSchema(db);
    if ((await adminPasswordState(db)) === null) {
      return {
        ok: false,
        error: "Thư viện chưa thiết lập mật khẩu quản trị. Thầy đặt mật khẩu lần đầu nhé.",
        token: null,
        setupRequired: true,
      };
    }
    const okUser = str(args.username, 60).trim() === ADMIN_USERNAME;
    const okPass = await checkPassword(db, str(args.password, 200));
    if (!okUser || !okPass) {
      // Chậm lại một nhịp để dò mật khẩu không hiệu quả.
      await new Promise((r) => setTimeout(r, 700));
      return {
        ok: false,
        error: "Tên đăng nhập hoặc mật khẩu chưa đúng. Thầy kiểm tra lại nhé.",
        token: null,
        setupRequired: false,
      };
    }
    return { ok: true, error: null, token: await createSession(db), setupRequired: false };
  },

  async setupAdmin(db, args) {
    await ensureSchema(db);
    if ((await adminPasswordState(db)) !== null) {
      return {
        ok: false,
        error: "Mật khẩu quản trị đã được thiết lập rồi. Thầy đăng nhập bằng mật khẩu đó nhé.",
        token: null,
      };
    }
    if (str(args.username, 60).trim() !== ADMIN_USERNAME) {
      return { ok: false, error: "Tên đăng nhập quản trị là: admin", token: null };
    }
    const password = str(args.password, 200);
    if (password.length < 6) {
      return { ok: false, error: "Mật khẩu cần ít nhất 6 ký tự.", token: null };
    }
    const salt = crypto.randomUUID();
    await setSetting(db, "admin_salt", salt);
    await setSetting(db, "admin_password_hash", await sha256Hex(`${salt}:${password}`));
    return { ok: true, error: null, token: await createSession(db) };
  },

  async logout(db, args) {
    await ensureSchema(db);
    await db.prepare("DELETE FROM admin_sessions WHERE token = ?").bind(str(args.token, 200)).run();
    return { ok: true, error: null };
  },

  async saveBook(db, args) {
    await ensureSchema(db);
    if (!(await isAdmin(db, args.token))) return { ok: false, error: SESSION_EXPIRED, id: null };
    const title = str(args.title, 160).trim();
    const topic = str(args.topic, 120).trim();
    if (!title) return { ok: false, error: "Thầy nhập tên sách trước nhé.", id: null };
    if (!topic) return { ok: false, error: "Thầy chọn hoặc nhập chủ đề cho sách nhé.", id: null };
    const colorRaw = str(args.color, 9).trim();
    const color = /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw : "#12355B";
    const { url, error } = validateUrl(str(args.url, 2000));
    if (error) return { ok: false, error, id: null };
    const seriesLabel = str(args.seriesLabel, 60).trim();
    const description = str(args.description, 600).trim();
    let sortOrder = Number.isInteger(args.sortOrder) ? Math.min(9999, Math.max(0, args.sortOrder)) : 0;
    const visible = args.visible === false ? 0 : 1;
    const now = Date.now();
    const id = Number.isInteger(args.id) && args.id > 0 ? args.id : null;
    if (id) {
      const res = await db
        .prepare(
          "UPDATE books SET title=?, series_label=?, topic=?, description=?, color=?, url=?, sort_order=?, visible=?, updated_at=? WHERE id=?",
        )
        .bind(title, seriesLabel, topic, description, color, url, sortOrder, visible, now, id)
        .run();
      if (!res.meta || res.meta.changes === 0) {
        return { ok: false, error: "Không tìm thấy sách này, có thể đã bị xóa.", id: null };
      }
      return { ok: true, error: null, id };
    }
    if (sortOrder === 0) {
      const row = await db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM books").first();
      sortOrder = (row ? row.m : 0) + 1;
    }
    const res = await db
      .prepare(
        "INSERT INTO books (title, series_label, topic, description, color, url, sort_order, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(title, seriesLabel, topic, description, color, url, sortOrder, visible, now, now)
      .run();
    return { ok: true, error: null, id: res.meta ? res.meta.last_row_id : null };
  },

  async deleteBook(db, args) {
    await ensureSchema(db);
    if (!(await isAdmin(db, args.token))) return { ok: false, error: SESSION_EXPIRED };
    await db.prepare("DELETE FROM books WHERE id = ?").bind(args.id).run();
    return { ok: true, error: null };
  },

  async setBookVisible(db, args) {
    await ensureSchema(db);
    if (!(await isAdmin(db, args.token))) return { ok: false, error: SESSION_EXPIRED };
    await db
      .prepare("UPDATE books SET visible = ?, updated_at = ? WHERE id = ?")
      .bind(args.visible ? 1 : 0, Date.now(), args.id)
      .run();
    return { ok: true, error: null };
  },

  async changePassword(db, args) {
    await ensureSchema(db);
    if (!(await isAdmin(db, args.token))) return { ok: false, error: SESSION_EXPIRED };
    if (!(await checkPassword(db, str(args.currentPassword, 200)))) {
      return { ok: false, error: "Mật khẩu hiện tại chưa đúng." };
    }
    const next = str(args.newPassword, 200);
    if (next.length < 6) return { ok: false, error: "Mật khẩu mới cần ít nhất 6 ký tự." };
    const salt = crypto.randomUUID();
    await setSetting(db, "admin_salt", salt);
    await setSetting(db, "admin_password_hash", await sha256Hex(`${salt}:${next}`));
    return { ok: true, error: null };
  },
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/actions") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let payload;
      try {
        payload = await request.json();
      } catch {
        return json({ error: "bad_json" }, 400);
      }
      const handler = actions[payload && payload.action];
      if (!handler) return json({ error: "unknown_action" }, 400);
      try {
        const data = await handler(env.DB, payload.args ?? {});
        return json({ data });
      } catch (err) {
        return json({ error: `server_error: ${err && err.message ? err.message : "unknown"}` }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
