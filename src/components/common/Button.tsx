import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  icon,
  loading = false,
  children,
  className,
  disabled,
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-medium whitespace-nowrap select-none rounded transition duration-150 ease-out active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100';

  const variantStyles = {
    primary:
      'bg-accent text-on-accent hover:bg-accent-hover border border-transparent',
    secondary:
      'bg-panel text-primary hover:bg-elevated border border-border hover:border-border-light',
    danger:
      'bg-danger text-on-danger hover:opacity-90 border border-transparent',
    ghost:
      'bg-transparent text-secondary hover:text-primary hover:bg-elevated border border-transparent',
    outline:
      'bg-transparent text-primary hover:bg-elevated border border-border hover:border-border-light',
  };

  const sizeStyles = {
    sm: 'text-2xs px-3 gap-1.5 h-9 md:h-8',
    md: 'text-xs px-4 gap-2 h-10 md:h-9',
    lg: 'text-sm px-5 gap-2.5 h-11',
  };

  return (
    <button
      className={twMerge(clsx(baseStyles, variantStyles[variant], sizeStyles[size], className))}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : (
        icon && <span className="flex-shrink-0">{icon}</span>
      )}
      {children}
    </button>
  );
};

