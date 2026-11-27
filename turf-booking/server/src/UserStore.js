// Single home for every user record. Routes use this class instead of touching
// the users table directly, so user data is read and written in one place.
export class UserStore {
  constructor(db) {
    this.db = db;
  }

  all() {
    return this.db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  }

  getById(id) {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
  }

  getByEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(clean) || null;
  }

  // The display name is the "username" staff search by. Names are not unique,
  // so every match is returned; an exact match is preferred over partial ones.
  findByName(name) {
    const q = String(name || '').trim().replace(/\s+/g, ' ');
    if (q.length < 2) return [];
    const exact = this.db
      .prepare('SELECT * FROM users WHERE name = ? COLLATE NOCASE ORDER BY id ASC')
      .all(q);
    if (exact.length) return exact;
    return this.db
      .prepare('SELECT * FROM users WHERE name LIKE ? COLLATE NOCASE ORDER BY id ASC LIMIT 20')
      .all(`%${q}%`);
  }

  create({ name, email, phone = '', passwordHash, role = 'client', isManager = 0 }) {
    return this.db
      .prepare('INSERT INTO users(name,email,phone,password_hash,role,is_manager) VALUES(?,?,?,?,?,?)')
      .run(name, email, phone, passwordHash, role, isManager);
  }

  // Everything staff are allowed to see — never the password hash.
  full(u) {
    if (!u) return null;
    return {
      id: u.id,
      username: u.name,
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.is_manager ? 'manager' : u.role,
      joined: u.created_at || null,
    };
  }

  // Fields safe to hand back to the browser at login / registration.
  session(u) {
    return {
      id: u.id,
      name: u.name,
      role: u.is_manager ? 'manager' : u.role,
      phone: u.phone || '',
    };
  }
}
