import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { type DataSourceSettings } from '@grafana/data';

import { ConfigEditor, type LogicMonitorOptions, type LogicMonitorSecureOptions } from './ConfigEditor';

function createDefaultConfigOptions(
  jsonData: Record<string, unknown> = {},
  secureJsonFields: Record<string, boolean> = {}
): DataSourceSettings<LogicMonitorOptions, LogicMonitorSecureOptions> {
  return {
    jsonData,
    secureJsonFields,
    access: 'proxy',
  } as unknown as DataSourceSettings<LogicMonitorOptions, LogicMonitorSecureOptions>;
}

describe('ConfigEditor', () => {
  it('renders without error', () => {
    expect(() =>
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />)
    ).not.toThrow();
  });

  it('renders the Connection, Authentication and Advanced settings sections', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />);
    expect(screen.getByText('Connection')).toBeInTheDocument();
    expect(screen.getByText('Authentication')).toBeInTheDocument();
    expect(screen.getByText('Advanced settings')).toBeInTheDocument();
    expect(screen.queryByText('Additional settings')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Account name \*/)).toBeInTheDocument();
  });

  it('does not render the intro text or debug logging setting', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ debug: true })} />);
    expect(screen.queryByText(/Before you can use/)).not.toBeInTheDocument();
    expect(screen.queryByText('Debug logging')).not.toBeInTheDocument();
  });

  it('does not render unsupported upstream Prometheus sections', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />);
    expect(screen.queryByText(/Prometheus server URL/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Basic authentication/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Prometheus type')).not.toBeInTheDocument();
    expect(screen.queryByText('Exemplars')).not.toBeInTheDocument();
  });

  it('stores the account name in jsonData', async () => {
    const onOptionsChange = jest.fn();
    render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions()} />);
    await userEvent.type(screen.getByLabelText(/^Account name \*/), 'k');
    expect(onOptionsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ jsonData: expect.objectContaining({ account: 'k' }) })
    );
  });

  it('defaults to bearer token authentication', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />);
    expect(screen.getByLabelText(/^Bearer token \*/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Access ID \*/)).not.toBeInTheDocument();
  });

  it('stores the token in secureJsonData', async () => {
    const onOptionsChange = jest.fn();
    render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions()} />);
    await userEvent.type(screen.getByLabelText(/^Bearer token \*/), 't');
    expect(onOptionsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ secureJsonData: expect.objectContaining({ token: 't' }) })
    );
  });

  it('switches the auth type to LMv1', async () => {
    const onOptionsChange = jest.fn();
    render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions()} />);
    await userEvent.click(screen.getByText('LMv1 (access ID and key)'));
    expect(onOptionsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ jsonData: expect.objectContaining({ authType: 'lmv1' }) })
    );
  });

  it('shows access ID and access key for LMv1 and stores the key in secureJsonData', async () => {
    const onOptionsChange = jest.fn();
    render(
      <ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions({ authType: 'lmv1' })} />
    );
    expect(screen.getByLabelText(/^Access ID \*/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Bearer token \*/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Access key \*/), 'k');
    expect(onOptionsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ secureJsonData: expect.objectContaining({ accessKey: 'k' }) })
    );
  });

  it('infers LMv1 for legacy settings with only an access ID and key', () => {
    render(
      <ConfigEditor
        onOptionsChange={() => {}}
        options={createDefaultConfigOptions({ accessId: 'id' }, { accessKey: true })}
      />
    );
    expect(screen.getByLabelText(/^Access ID \*/)).toHaveValue('id');
  });

  it('shows a migratable legacy portal as the account name without marking form dirty on mount, and persists it on edit', async () => {
    const onOptionsChange = jest.fn();
    render(
      <ConfigEditor
        onOptionsChange={onOptionsChange}
        options={createDefaultConfigOptions({ portal: 'https://acme.logicmonitor.com/' })}
      />
    );
    const accountInput = screen.getByLabelText(/^Account name \*/);
    expect(accountInput).toHaveValue('acme');
    expect(onOptionsChange).not.toHaveBeenCalled();

    await userEvent.click(accountInput);
    await userEvent.tab();
    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({ jsonData: expect.objectContaining({ account: 'acme' }) })
    );
  });

  it('normalizes a valid account name on blur', async () => {
    const onOptionsChange = jest.fn();
    render(
      <ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions({ account: ' Acme ' })} />
    );
    const input = screen.getByLabelText(/^Account name \*/);
    await userEvent.click(input);
    await userEvent.tab();
    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({ jsonData: expect.objectContaining({ account: 'acme' }) })
    );
  });

  it('does not use a non-LogicMonitor legacy portal as the account name', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ portal: 'evil.com' })} />);
    expect(screen.getByLabelText(/^Account name \*/)).toHaveValue('');
  });

  describe('account name field', () => {
    it('renders the placeholder and suffix in a compact inline row', () => {
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />);
      expect(screen.getByLabelText(/^Account name \*/)).toHaveAttribute('placeholder', 'acme');
      expect(screen.getByText('.logicmonitor.com')).toBeInTheDocument();
      expect(screen.queryByText(/^Portal URL:/)).not.toBeInTheDocument();
    });

    it('shows a live portal URL preview for a valid account', () => {
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ account: ' Acme ' })} />);
      expect(screen.getByText('Portal URL: https://acme.logicmonitor.com')).toBeInTheDocument();
      expect(screen.queryByText(/not the full domain/)).not.toBeInTheDocument();
    });

    it.each([
      'https://acme.logicmonitor.com',
      'acme.logicmonitor.com',
      'evil.com',
      '127.0.0.1',
      'acme:8080',
      'acme/path',
      'a@b',
    ])('hints to enter only the account name when %s is pasted', (value) => {
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ account: value })} />);
      expect(screen.getByText('Enter only "acme", not the full domain')).toBeInTheDocument();
      expect(screen.queryByText(/^Portal URL:/)).not.toBeInTheDocument();
    });

    it('stores the pasted value as typed', async () => {
      const onOptionsChange = jest.fn();
      render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions()} />);
      await userEvent.click(screen.getByLabelText(/^Account name \*/));
      await userEvent.paste('https://acme.logicmonitor.com');
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ account: 'https://acme.logicmonitor.com' }) })
      );
    });

    it('rejects invalid characters', () => {
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ account: '-acme' })} />);
      expect(screen.getByText(/Use only lowercase letters, numbers and hyphens/)).toBeInTheDocument();
      expect(screen.queryByText(/^Portal URL:/)).not.toBeInTheDocument();
    });
  });

  it('stores the API timeout in jsonData as a number', async () => {
    const onOptionsChange = jest.fn();
    render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions({ lmTimeout: 1 })} />);
    const input = screen.getByLabelText(/^Timeout/);
    expect(input).toHaveValue(1);
    expect(input).toHaveAttribute('placeholder', '60');
    await userEvent.type(input, '2');
    expect(onOptionsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ jsonData: expect.objectContaining({ lmTimeout: 12 }) })
    );
  });

  it('flags an out-of-range LogicMonitor API timeout', () => {
    render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ lmTimeout: 601 })} />);
    expect(screen.getByText('Enter a whole number between 1 and 600.')).toBeInTheDocument();
  });

  describe('Advanced settings section', () => {
    it('renders Prometheus-style inline subsections and placeholders', () => {
      render(<ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions()} />);
      expect(screen.getByText('Advanced settings')).toBeInTheDocument();
      expect(
        screen.getByText(
          'Additional settings are optional settings that can be configured for more control over your data source.'
        )
      ).toBeInTheDocument();
      expect(screen.getByText('Requests')).toBeInTheDocument();
      expect(screen.getByText('Retries and rate limiting')).toBeInTheDocument();
      expect(screen.getByText('Interval behaviour')).toBeInTheDocument();
      expect(screen.getByText('Query editor')).toBeInTheDocument();
      expect(screen.getByText('Metadata cache')).toBeInTheDocument();
      expect(screen.getByLabelText(/^Timeout/)).toHaveAttribute('placeholder', '60');
      expect(screen.getByLabelText(/^Parallel chunks/)).toHaveAttribute('placeholder', '10');
      expect(screen.getByLabelText(/^Concurrent requests/)).toHaveAttribute('placeholder', '16');
      expect(screen.getByLabelText(/^Attempts per request/)).toHaveAttribute('placeholder', '3');
      expect(screen.getByLabelText(/^Rate-limit wait/)).toHaveAttribute('placeholder', '2');
      expect(screen.getByLabelText(/^Scrape interval/)).toHaveAttribute('placeholder', '15s');
      expect(screen.getByLabelText(/^Default editor/)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Disable metrics lookup/)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Cache TTL/)).toHaveAttribute('placeholder', '60');
      expect(screen.getByLabelText(/^Cache size/)).toHaveAttribute('placeholder', '1000');
    });

    it('stores limits in jsonData as numbers and clears when emptied', async () => {
      const onOptionsChange = jest.fn();
      render(
        <ConfigEditor
          onOptionsChange={onOptionsChange}
          options={createDefaultConfigOptions({ queryRangeWorkers: 4 })}
        />
      );
      const input = screen.getByLabelText(/^Parallel chunks/);
      expect(input).toHaveValue(4);
      await userEvent.type(screen.getByLabelText(/^Rate-limit wait/), '5');
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ maxRateLimitWaitSeconds: 5 }) })
      );
      await userEvent.clear(input);
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ queryRangeWorkers: undefined }) })
      );
    });

    it('flags out-of-range limits', () => {
      render(
        <ConfigEditor
          onOptionsChange={() => {}}
          options={createDefaultConfigOptions({ maxConcurrentRequests: 101, cacheTTLSeconds: 1.5 })}
        />
      );
      expect(screen.getByText('Enter a whole number between 1 and 100.')).toBeInTheDocument();
      expect(screen.getByText('Enter a whole number between 1 and 3600.')).toBeInTheDocument();
    });

    it('configures scrape interval, default editor mode, and disable metrics lookup', async () => {
      const onOptionsChange = jest.fn();
      render(<ConfigEditor onOptionsChange={onOptionsChange} options={createDefaultConfigOptions()} />);

      const intervalInput = screen.getByLabelText(/^Scrape interval/);
      expect(intervalInput).toHaveAttribute('placeholder', '15s');

      await userEvent.click(intervalInput);
      await userEvent.paste('60s');
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ timeInterval: '60s' }) })
      );

      await userEvent.click(screen.getByLabelText(/^Default editor/));
      await userEvent.click(screen.getByRole('option', { name: 'Code' }));
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ defaultEditor: 'code' }) })
      );

      await userEvent.click(screen.getByLabelText(/^Disable metrics lookup/));
      expect(onOptionsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ jsonData: expect.objectContaining({ disableMetricsLookup: true }) })
      );
    });

    it('flags an invalid scrape interval', () => {
      render(
        <ConfigEditor onOptionsChange={() => {}} options={createDefaultConfigOptions({ timeInterval: 'invalid' })} />
      );
      expect(
        screen.getByText('Enter a positive duration using units ms, s, m, h, d, w, M or y (for example 60s or 1m).')
      ).toBeInTheDocument();
    });
  });
});
