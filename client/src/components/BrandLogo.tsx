import { useId } from 'react';

export interface BrandLogoProps {
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
}

const SIZE_PX: Readonly<Record<'sm' | 'md' | 'lg', number>> = {
  sm: 32,
  md: 38,
  lg: 46,
};

/**
 * Logo vector SVG dùng chung cho toàn bộ hệ thống Cổng Liên thông Y tế:
 * kết hợp biểu tượng chữ thập y tế với các nút liên thông cổng API trên nền gradient xanh y tế – xanh ngọc.
 * Thuần JSX (không chèn chuỗi HTML thô), tương thích hoàn toàn với CSP.
 */
export function BrandLogo({ size = 'md', className }: BrandLogoProps) {
  const gradientId = useId();
  const px = SIZE_PX[size];
  const cls = className ? `brand-logo-svg ${className}` : 'brand-logo-svg';

  return (
    <span
      className={`brand-logo-frame brand-logo-${size}`}
      aria-hidden="true"
      data-testid="app-brand-logo"
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={cls}
        focusable="false"
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="4"
            y1="4"
            x2="44"
            y2="44"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1d4ed8" />
            <stop offset="55%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#0d9488" />
          </linearGradient>
        </defs>

        {/* Nền bo tròn nhận diện y tế - liên thông */}
        <rect width="48" height="48" rx="12" fill={`url(#${gradientId})`} />
        <rect
          x="1"
          y="1"
          width="46"
          height="46"
          rx="11"
          stroke="#ffffff"
          strokeOpacity="0.22"
          strokeWidth="1.5"
        />

        {/* Vòng kết nối API đa phân hệ */}
        <path
          d="M11 24C11 16.82 16.82 11 24 11C28.85 11 33.08 13.66 35.31 17.6"
          stroke="#bae6fd"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M37 24C37 31.18 31.18 37 24 37C19.15 37 14.92 34.34 12.69 30.4"
          stroke="#99f6e4"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Các điểm nút cổng tích hợp */}
        <circle cx="36" cy="17.5" r="2.75" fill="#ffffff" />
        <circle cx="12" cy="30.5" r="2.75" fill="#ffffff" />

        {/* Biểu tượng chữ thập y tế ở tâm */}
        <rect x="21" y="15.5" width="6" height="17" rx="2" fill="#ffffff" />
        <rect x="15.5" y="21" width="17" height="6" rx="2" fill="#ffffff" />
      </svg>
    </span>
  );
}
