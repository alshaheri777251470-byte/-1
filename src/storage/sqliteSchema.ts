export const SQLITE_DB_NAME = 'mortakiz_vault';
export const SQLITE_SCHEMA_VERSION = 1;

export const SQLITE_SCHEMA_STATEMENTS: string[] = [
  `PRAGMA foreign_keys = ON;`,

  // 1. Schema versioning & WAL incomplete-operation recovery journal
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL,
    description TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS wal_pending_ops (
    op_id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    module TEXT NOT NULL,
    action TEXT NOT NULL,
    payload_checksum TEXT,
    status TEXT NOT NULL DEFAULT 'in_progress'
  );`,

  // 2. App metadata & encrypted vault envelope
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    encrypted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS central_config (
    id TEXT PRIMARY KEY,
    uzlah_info TEXT,
    manager_name TEXT,
    manager_phone TEXT,
    manager_notes TEXT,
    extra_fields_json TEXT,
    updated_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS central_org_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title_or_role TEXT,
    holder_or_head TEXT,
    unit_or_scope TEXT,
    item_date TEXT,
    body_or_tasks TEXT,
    status TEXT,
    extra_fields_json TEXT
  );`,

  // 3. Core geographic & administrative tables
  `CREATE TABLE IF NOT EXISTS villages (
    id TEXT PRIMARY KEY,
    code TEXT,
    name TEXT NOT NULL,
    uzlah TEXT,
    district TEXT,
    governorate TEXT,
    location TEXT,
    coords TEXT,
    pop INTEGER DEFAULT 0,
    families INTEGER DEFAULT 0,
    males INTEGER DEFAULT 0,
    females INTEGER DEFAULT 0,
    notes TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS census_records (
    id TEXT PRIMARY KEY,
    village_id TEXT,
    village TEXT,
    census_date TEXT,
    period_label TEXT,
    total_pop INTEGER DEFAULT 0,
    males INTEGER DEFAULT 0,
    females INTEGER DEFAULT 0,
    families INTEGER DEFAULT 0,
    children INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS residents (
    id TEXT PRIMARY KEY,
    village_id TEXT,
    name TEXT NOT NULL,
    village TEXT,
    family_count INTEGER DEFAULT 0,
    job TEXT,
    phone TEXT,
    role TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS figures (
    id TEXT PRIMARY KEY,
    category TEXT,
    name TEXT NOT NULL,
    scope TEXT,
    village_id TEXT,
    village TEXT,
    phone TEXT,
    specialty TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS schools (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    sector_type TEXT,
    village_id TEXT,
    village TEXT,
    type TEXT,
    stage TEXT,
    principal TEXT,
    teachers_count INTEGER DEFAULT 0,
    students_count INTEGER DEFAULT 0,
    classes_count INTEGER DEFAULT 0,
    coords TEXT,
    building_status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS teachers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    school_id TEXT,
    school_name TEXT,
    village_id TEXT,
    specialty TEXT,
    qualification TEXT,
    experience_years INTEGER DEFAULT 0,
    job_status TEXT,
    phone TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE SET NULL,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS education_programs (
    id TEXT PRIMARY KEY,
    sub_type TEXT,
    title TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    school_id TEXT,
    organizer TEXT,
    beneficiaries_count INTEGER DEFAULT 0,
    prog_date TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL,
    FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS mosques (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    location TEXT,
    caretaker TEXT,
    khatib TEXT,
    khatib_phone TEXT,
    coords TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS facilities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    village_id TEXT,
    village TEXT,
    manager TEXT,
    status TEXT,
    coords TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS admin_units (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT,
    parent_id TEXT,
    village_id TEXT,
    village TEXT,
    head TEXT,
    compliance INTEGER DEFAULT 0,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    type TEXT,
    start_date TEXT,
    end_date TEXT,
    cost TEXT,
    progress INTEGER DEFAULT 0,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS admin_tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    unit_id TEXT,
    unit_name TEXT,
    village_id TEXT,
    village TEXT,
    project_id TEXT,
    assigned_date TEXT,
    due_date TEXT,
    priority TEXT,
    status TEXT,
    progress INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (unit_id) REFERENCES admin_units(id) ON DELETE SET NULL,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS studies (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    sector TEXT,
    priority TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  // 4. Field operations, reports, sessions & issues
  `CREATE TABLE IF NOT EXISTS daily_activities (
    id TEXT PRIMARY KEY,
    act_date TEXT,
    title TEXT NOT NULL,
    type TEXT,
    village_id TEXT,
    village TEXT,
    target_type TEXT,
    target_id TEXT,
    beneficiaries INTEGER DEFAULT 0,
    axis TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS councils (
    id TEXT PRIMARY KEY,
    session_type TEXT,
    sess_date TEXT,
    location TEXT,
    village_id TEXT,
    village TEXT,
    topic TEXT,
    attendance_count INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS field_visits (
    id TEXT PRIMARY KEY,
    visit_date TEXT,
    place TEXT,
    village_id TEXT,
    village TEXT,
    target_entity TEXT,
    purpose TEXT,
    follow_up_status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS meetings (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    mtg_date TEXT,
    place TEXT,
    village_id TEXT,
    village TEXT,
    organizer TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    field TEXT,
    organizer TEXT,
    place TEXT,
    course_date TEXT,
    participants_count INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS service_issues (
    id TEXT PRIMARY KEY,
    record_no TEXT,
    issue_date TEXT,
    subject TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    issue_type TEXT,
    priority TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS social_affairs (
    id TEXT PRIMARY KEY,
    program_name TEXT NOT NULL,
    category TEXT,
    village_id TEXT,
    village TEXT,
    beneficiaries_count INTEGER DEFAULT 0,
    prog_date TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS safety_incidents (
    id TEXT PRIMARY KEY,
    inc_date TEXT,
    village_id TEXT,
    village TEXT,
    category TEXT,
    severity TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS catalog_items (
    id TEXT PRIMARY KEY,
    code TEXT,
    category TEXT,
    title TEXT NOT NULL,
    spec TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS archive_documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT,
    linked_to TEXT,
    village_id TEXT,
    unit_id TEXT,
    doc_date TEXT,
    confidentiality TEXT,
    file_name TEXT,
    file_type TEXT,
    file_size INTEGER DEFAULT 0,
    blob_id TEXT,
    local_file_path TEXT,
    file_sha256 TEXT,
    encrypted INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL,
    FOREIGN KEY (unit_id) REFERENCES admin_units(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS structured_reports (
    id TEXT PRIMARY KEY,
    report_date TEXT,
    report_type TEXT,
    uzlah TEXT,
    village_id TEXT,
    village_name TEXT,
    reporter_name TEXT,
    quality_score INTEGER DEFAULT 0,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  // 5. Dynamic builder, config, trash, logs, backups, files & search index
  `CREATE TABLE IF NOT EXISTS unit_configs (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    icon TEXT,
    description TEXT,
    sort_order INTEGER DEFAULT 0,
    visible INTEGER DEFAULT 1
  );`,

  `CREATE TABLE IF NOT EXISTS custom_sections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    icon TEXT,
    sort_order INTEGER DEFAULT 0,
    visible INTEGER DEFAULT 1,
    extra_fields_json TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS custom_section_records (
    id TEXT PRIMARY KEY,
    section_id TEXT NOT NULL,
    title TEXT NOT NULL,
    village_id TEXT,
    village TEXT,
    rec_date TEXT,
    status TEXT,
    archived INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT,
    payload_json TEXT,
    FOREIGN KEY (section_id) REFERENCES custom_sections(id) ON DELETE CASCADE,
    FOREIGN KEY (village_id) REFERENCES villages(id) ON DELETE SET NULL
  );`,

  `CREATE TABLE IF NOT EXISTS custom_fields (
    id TEXT PRIMARY KEY,
    target_section TEXT NOT NULL,
    label TEXT NOT NULL,
    field_type TEXT NOT NULL,
    required INTEGER DEFAULT 0,
    default_value TEXT,
    options_text TEXT,
    linked_module TEXT,
    visible INTEGER DEFAULT 1
  );`,

  `CREATE TABLE IF NOT EXISTS trash_bin (
    id TEXT PRIMARY KEY,
    deleted_at TEXT NOT NULL,
    source_type TEXT NOT NULL,
    collection_name TEXT,
    module_label TEXT,
    record_title TEXT,
    payload_json TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS operations_log (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    action TEXT NOT NULL,
    module_key TEXT,
    module_label TEXT,
    record_id TEXT,
    record_title TEXT,
    result TEXT,
    details TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS local_backups (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    total_records INTEGER NOT NULL,
    villages_count INTEGER NOT NULL,
    checksum TEXT NOT NULL,
    encrypted INTEGER NOT NULL DEFAULT 1,
    file_path TEXT,
    snapshot_payload TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS internal_files_index (
    file_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    doc_id TEXT,
    village_id TEXT,
    file_name TEXT NOT NULL,
    mime_type TEXT,
    relative_path TEXT NOT NULL,
    size_bytes INTEGER DEFAULT 0,
    sha256 TEXT,
    encrypted INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS search_index (
    id TEXT PRIMARY KEY,
    module TEXT NOT NULL,
    village_id TEXT,
    item_date TEXT,
    title TEXT NOT NULL,
    subtitle TEXT,
    tokens TEXT
  );`,

  // 6. Performance & lookup indexes
  `CREATE INDEX IF NOT EXISTS idx_villages_name ON villages(name);`,
  `CREATE INDEX IF NOT EXISTS idx_census_village ON census_records(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_residents_village ON residents(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_figures_village ON figures(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_schools_village ON schools(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_teachers_school ON teachers(school_id);`,
  `CREATE INDEX IF NOT EXISTS idx_mosques_village ON mosques(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_facilities_village ON facilities(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_projects_village_status ON projects(village_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON admin_tasks(status, due_date);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_village ON admin_tasks(village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_daily_date_village ON daily_activities(act_date, village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_visits_village_status ON field_visits(village_id, follow_up_status);`,
  `CREATE INDEX IF NOT EXISTS idx_issues_status_village ON service_issues(status, village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_archive_village_date ON archive_documents(village_id, doc_date);`,
  `CREATE INDEX IF NOT EXISTS idx_archive_blob ON archive_documents(blob_id);`,
  `CREATE INDEX IF NOT EXISTS idx_reports_date_village ON structured_reports(report_date, village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_custom_sec_rec ON custom_section_records(section_id, village_id);`,
  `CREATE INDEX IF NOT EXISTS idx_ops_log_ts ON operations_log(timestamp);`,
  `CREATE INDEX IF NOT EXISTS idx_files_cat_doc ON internal_files_index(category, doc_id);`,
  `CREATE INDEX IF NOT EXISTS idx_search_module ON search_index(module, village_id);`,
];

export function getSqliteSchemaSummary() {
  const tables = SQLITE_SCHEMA_STATEMENTS.filter((s) => s.trimStart().startsWith('CREATE TABLE')).length;
  const indexes = SQLITE_SCHEMA_STATEMENTS.filter((s) => s.trimStart().startsWith('CREATE INDEX')).length;
  const foreignKeys = SQLITE_SCHEMA_STATEMENTS.reduce((acc, s) => {
    const matches = s.match(/FOREIGN KEY/g);
    return acc + (matches ? matches.length : 0);
  }, 0);
  return {
    dbName: SQLITE_DB_NAME,
    schemaVersion: SQLITE_SCHEMA_VERSION,
    tablesCount: tables,
    indexesCount: indexes,
    foreignKeysCount: foreignKeys,
  };
}
