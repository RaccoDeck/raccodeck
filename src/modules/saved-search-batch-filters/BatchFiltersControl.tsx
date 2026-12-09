import React from 'react';
import type { RedwoodStatusTone } from '../../core/ui-kit/redwood-primitives';
import { RedwoodButton, RedwoodStatus } from '../../ui/components/RedwoodPrimitives';

export interface BatchFiltersControlProps {
  buttonId: string;
  buttonLabel: string;
  buttonTitle: string;
  disabled: boolean;
  statusText: string;
  statusTone?: RedwoodStatusTone;
  onApply: () => void;
  onReset?: () => void;
  resetLabel?: string;
  resetTitle?: string;
  showReset?: boolean;
  styles: string;
}

export const BatchFiltersControl: React.FC<BatchFiltersControlProps> = ({
  buttonId,
  buttonLabel,
  buttonTitle,
  disabled,
  statusText,
  statusTone = 'neutral',
  onApply,
  onReset,
  resetLabel = 'Reset',
  resetTitle = 'Reset filters',
  showReset = false,
  styles,
}) => {
  return (
    <>
      <style>{styles}</style>
      <div className="controls">
        <RedwoodButton
          id={buttonId}
          variant="primary"
          icon="filter"
          disabled={disabled}
          title={buttonTitle}
          onClick={onApply}
        >
          {buttonLabel}
        </RedwoodButton>
        {showReset && onReset ? (
          <RedwoodButton
            id={`${buttonId}-reset`}
            variant="secondary"
            icon="refresh"
            title={resetTitle}
            onClick={onReset}
          >
            {resetLabel}
          </RedwoodButton>
        ) : null}
        <RedwoodStatus data-testid="batch-filters-status" tone={statusTone}>
          {statusText}
        </RedwoodStatus>
      </div>
    </>
  );
};

