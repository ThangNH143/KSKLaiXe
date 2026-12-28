-- Migration 003_cslt.sql — Khởi tạo 3 bảng lưu trú CSLT Bộ Công An (ARCHITECTURE.md §5 & CSLT-SPEC.md §4)
-- Quy tắc an toàn:
-- 1. 100% tên bảng bắt buộc có tiền tố gksk_ (nâng tổng số lên 8 bảng gksk_*)
-- 2. Kiểm tra IF OBJECT_ID(...) IS NULL trước khi CREATE TABLE để an toàn tuyệt đối trên DB đang vận hành
-- 3. Mỗi chỉ mục đều kiểm tra IF NOT EXISTS trên sys.indexes trước khi CREATE INDEX

IF OBJECT_ID(N'dbo.gksk_cslt_batches', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_cslt_batches (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    cslt_env       VARCHAR(16) NOT NULL,
    source_type    VARCHAR(24) NOT NULL,
    source_label   NVARCHAR(255) NOT NULL,
    qt             INT NOT NULL,
    fetched_count  INT NOT NULL DEFAULT 0,
    inserted_count INT NOT NULL DEFAULT 0,
    updated_count  INT NOT NULL DEFAULT 0,
    skipped_count  INT NOT NULL DEFAULT 0,
    created_by     NVARCHAR(64) NOT NULL,
    created_at     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID(N'dbo.gksk_cslt_cases', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_cslt_cases (
    id               INT IDENTITY(1,1) PRIMARY KEY,
    cslt_env         VARCHAR(16) NOT NULL,
    record_key       NVARCHAR(80) NOT NULL,
    so_benh_an       NVARCHAR(64) NULL,
    qt               INT NOT NULL,
    ho_ten           NVARCHAR(255) NOT NULL,
    so_giay_to       NVARCHAR(32) NOT NULL DEFAULT N'',
    khoa_id          INT NULL,
    ten_khoa         NVARCHAR(255) NOT NULL DEFAULT N'',
    ngay_den_date    CHAR(10) NULL,
    ngay_di_date     CHAR(10) NULL,
    case_fields_json NVARCHAR(MAX) NOT NULL,
    data_sha256      CHAR(64) NOT NULL,
    status           VARCHAR(20) NOT NULL,
    previous_status  VARCHAR(20) NULL,
    manual_edited    BIT NOT NULL DEFAULT 0,
    last_action      VARCHAR(24) NULL,
    last_extended_to VARCHAR(32) NULL,
    last_message     NVARCHAR(500) NULL,
    cslt_id          NVARCHAR(40) NULL,
    batch_id         INT NULL REFERENCES dbo.gksk_cslt_batches(id),
    first_sent_at    DATETIME2 NULL,
    updated_by       NVARCHAR(64) NOT NULL,
    created_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT ux_gksk_cslt_case_env_key UNIQUE (cslt_env, record_key)
  );
END;

IF OBJECT_ID(N'dbo.gksk_cslt_submissions', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_cslt_submissions (
    id               INT IDENTITY(1,1) PRIMARY KEY,
    case_id          INT NOT NULL REFERENCES dbo.gksk_cslt_cases(id) ON DELETE CASCADE,
    cslt_env         VARCHAR(16) NOT NULL,
    action           VARCHAR(24) NOT NULL,
    operation        VARCHAR(32) NOT NULL,
    http_status      INT NULL,
    api_code         VARCHAR(32) NULL,
    result_status    VARCHAR(20) NOT NULL,
    cslt_id          NVARCHAR(40) NULL,
    cslt_username    NVARCHAR(64) NULL,
    actor_username   NVARCHAR(64) NOT NULL,
    extended_to      VARCHAR(32) NULL,
    response_message NVARCHAR(500) NULL,
    created_at       DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = N'ix_gksk_cslt_case_env_qt_status'
    AND object_id = OBJECT_ID(N'dbo.gksk_cslt_cases')
)
BEGIN
  CREATE INDEX ix_gksk_cslt_case_env_qt_status ON dbo.gksk_cslt_cases(cslt_env, qt, status);
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = N'ix_gksk_cslt_case_env_ngayden'
    AND object_id = OBJECT_ID(N'dbo.gksk_cslt_cases')
)
BEGIN
  CREATE INDEX ix_gksk_cslt_case_env_ngayden ON dbo.gksk_cslt_cases(cslt_env, ngay_den_date);
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = N'ix_gksk_cslt_case_env_soba'
    AND object_id = OBJECT_ID(N'dbo.gksk_cslt_cases')
)
BEGIN
  CREATE INDEX ix_gksk_cslt_case_env_soba ON dbo.gksk_cslt_cases(cslt_env, so_benh_an);
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = N'ix_gksk_cslt_sub_case'
    AND object_id = OBJECT_ID(N'dbo.gksk_cslt_submissions')
)
BEGIN
  CREATE INDEX ix_gksk_cslt_sub_case ON dbo.gksk_cslt_submissions(case_id, id DESC);
END;
