-- Migration 004_rbac.sql — Khởi tạo 4 bảng Phân quyền theo Nhóm & Ghi đè từng User (ARCHITECTURE.md §5)
-- Quy tắc an toàn:
-- 1. 100% tên bảng bắt buộc có tiền tố gksk_ (nâng tổng số từ 8 lên 12 bảng gksk_*)
-- 2. Kiểm tra IF OBJECT_ID(..., N'U') IS NULL trước khi CREATE TABLE để an toàn tuyệt đối trên DB đang vận hành
-- 3. Ràng buộc khóa ngoại ON DELETE CASCADE và CHECK (effect IN ('allow', 'deny'))

IF OBJECT_ID(N'dbo.gksk_roles', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_roles (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    code        VARCHAR(64) NOT NULL,
    name        NVARCHAR(128) NOT NULL,
    description NVARCHAR(500) NOT NULL DEFAULT N'',
    is_system   BIT NOT NULL DEFAULT 0,
    created_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT ux_gksk_roles_code UNIQUE (code)
  );
END;

IF OBJECT_ID(N'dbo.gksk_role_permissions', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_role_permissions (
    role_id         INT NOT NULL REFERENCES dbo.gksk_roles(id) ON DELETE CASCADE,
    permission_code VARCHAR(64) NOT NULL,
    CONSTRAINT pk_gksk_role_permissions PRIMARY KEY (role_id, permission_code)
  );
END;

IF OBJECT_ID(N'dbo.gksk_user_roles', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_user_roles (
    user_id INT NOT NULL REFERENCES dbo.gksk_users(id) ON DELETE CASCADE,
    role_id INT NOT NULL REFERENCES dbo.gksk_roles(id) ON DELETE CASCADE,
    CONSTRAINT pk_gksk_user_roles PRIMARY KEY (user_id, role_id)
  );
END;

IF OBJECT_ID(N'dbo.gksk_user_permissions', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.gksk_user_permissions (
    user_id         INT NOT NULL REFERENCES dbo.gksk_users(id) ON DELETE CASCADE,
    permission_code VARCHAR(64) NOT NULL,
    effect          VARCHAR(8) NOT NULL,
    CONSTRAINT pk_gksk_user_permissions PRIMARY KEY (user_id, permission_code),
    CONSTRAINT ck_gksk_user_permissions_effect CHECK (effect IN ('allow', 'deny'))
  );
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = N'ix_gksk_user_roles_role'
    AND object_id = OBJECT_ID(N'dbo.gksk_user_roles')
)
BEGIN
  CREATE INDEX ix_gksk_user_roles_role ON dbo.gksk_user_roles(role_id);
END;
