import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ErrorBoundary from '../ErrorBoundary';

function ExplodingComponent(): JSX.Element {
  throw new Error('boom during render');
}

describe('ErrorBoundary', () => {
  it('catches render errors and displays recovery UI instead of blank screen', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ExplodingComponent />
      </ErrorBoundary>,
    );

    expect(screen.getByText('页面加载遇到了问题')).toBeInTheDocument();
    expect(screen.getByText('boom during render')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新加载页面' })).toBeInTheDocument();

    spy.mockRestore();
  });
});
