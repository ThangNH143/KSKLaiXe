import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  EnvBannerContext,
  isSameEnvBannerDescriptor,
  type BannerRegistration,
  type EnvBannerContextValue,
  type ModuleEnvBannerDescriptor,
} from './envBannerModel';

export interface EnvBannerProviderProps {
  readonly children: ReactNode;
}

/**
 * Provider quản lý trạng thái banner Production duy nhất cho toàn bộ ứng dụng.
 * Các trang phân hệ (`/cslt` hoặc phân hệ mở rộng tương lai) đăng ký qua `useModuleEnvBanner`.
 */
export function EnvBannerProvider({ children }: EnvBannerProviderProps) {
  const [activeRegistration, setActiveRegistration] =
    useState<BannerRegistration | null>(null);

  const registerBanner = useCallback(
    (ownerId: string, descriptor: ModuleEnvBannerDescriptor) => {
      setActiveRegistration((prev) => {
        if (
          prev &&
          prev.ownerId === ownerId &&
          isSameEnvBannerDescriptor(prev.descriptor, descriptor)
        ) {
          return prev;
        }
        return { ownerId, descriptor };
      });
    },
    [],
  );

  const unregisterBanner = useCallback((ownerId: string) => {
    setActiveRegistration((prev) => (prev?.ownerId === ownerId ? null : prev));
  }, []);

  const value = useMemo<EnvBannerContextValue>(
    () => ({
      activeRegistration,
      registerBanner,
      unregisterBanner,
    }),
    [activeRegistration, registerBanner, unregisterBanner],
  );

  return (
    <EnvBannerContext.Provider value={value}>
      {children}
    </EnvBannerContext.Provider>
  );
}
