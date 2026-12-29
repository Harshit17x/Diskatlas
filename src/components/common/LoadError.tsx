import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';

/** Says why a screen has nothing to show. Having no scan yet is not an error. */
export const LoadError: React.FC<{ error: string | null; onRetry: () => void }> = ({ error, onRetry }) => {
  if (!error || error.includes('No completed scan')) return null;
  return (
    <Card padding="md" role="alert" className="anim-fade flex flex-wrap items-center gap-3">
      <AlertTriangle className="h-4 w-4 flex-shrink-0 text-warning" />
      <p className="min-w-[200px] flex-1 text-xs">
        <span className="font-semibold">This could not be loaded.</span> <span className="text-secondary">{error}</span>
      </p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  );
};
