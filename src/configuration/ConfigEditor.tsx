import { css } from '@emotion/css';

import { type DataSourcePluginOptionsEditorProps, type DataSourceSettings } from '@grafana/data';
import { t } from '@grafana/i18n';
import { ConfigSection, ConfigSubSection } from '@grafana/plugin-ui';
import { PROM_CONFIG_LABEL_WIDTH, type PromOptions, type QueryEditorMode } from '@grafana/prometheus';
import { config } from '@grafana/runtime';
import {
  Box,
  Combobox,
  type ComboboxOption,
  Divider,
  InlineField,
  Input,
  RadioButtonGroup,
  SecretInput,
  SecureSocksProxySettings,
  Stack,
  Switch,
  useTheme2,
} from '@grafana/ui';

export type AuthType = 'bearer' | 'lmv1';

export interface LogicMonitorOptions extends PromOptions {
  account?: string;
  authType?: AuthType | (string & {});
  accessId?: string;
  lmTimeout?: number;
  portal?: string;
  queryRangeWorkers?: number;
  maxConcurrentRequests?: number;
  maxRetryAttempts?: number;
  maxRateLimitWaitSeconds?: number;
  cacheTTLSeconds?: number;
  cacheMaxEntries?: number;
}

export interface LogicMonitorSecureOptions {
  token?: string;
  accessKey?: string;
}

type Settings = DataSourceSettings<LogicMonitorOptions, LogicMonitorSecureOptions>;

export type Props = DataSourcePluginOptionsEditorProps<LogicMonitorOptions, LogicMonitorSecureOptions>;

function getAuthTypeOptions(): Array<{ label: string; value: AuthType; description: string }> {
  return [
    {
      label: t('config-editor.auth.method.bearer', 'Bearer token'),
      value: 'bearer',
      description: t('config-editor.auth.method.bearer-description', 'Recommended. A single LogicMonitor API token.'),
    },
    {
      label: t('config-editor.auth.method.lmv1', 'LMv1 (access ID and key)'),
      value: 'lmv1',
      description: t(
        'config-editor.auth.method.lmv1-description',
        'A LogicMonitor API token made of an access ID and an access key.'
      ),
    },
  ];
}

export const DEFAULT_LM_TIMEOUT = 60;
export const MIN_LM_TIMEOUT = 1;
export const MAX_LM_TIMEOUT = 600;

type AdvancedSettingKey =
  | 'lmTimeout'
  | 'queryRangeWorkers'
  | 'maxConcurrentRequests'
  | 'maxRetryAttempts'
  | 'maxRateLimitWaitSeconds'
  | 'cacheTTLSeconds'
  | 'cacheMaxEntries';

interface AdvancedSetting {
  key: AdvancedSettingKey;
  label: string;
  description: string;
  defaultValue: number;
  min: number;
  max: number;
  suffix?: string;
}

interface AdvancedSettingGroup {
  title: string;
  settings: AdvancedSetting[];
}

export function getAdvancedSettingGroups(): AdvancedSettingGroup[] {
  const seconds = t('config-editor.advanced.unit.seconds', 'seconds');
  return [
    {
      title: t('config-editor.advanced.requests.title', 'Requests'),
      settings: [
        {
          key: 'lmTimeout',
          label: t('config-editor.advanced.lm-timeout.label', 'Timeout'),
          description: t(
            'config-editor.advanced.lm-timeout.description',
            'Time allowed for each LogicMonitor API call, including all chunks of a long time range.'
          ),
          defaultValue: DEFAULT_LM_TIMEOUT,
          min: MIN_LM_TIMEOUT,
          max: MAX_LM_TIMEOUT,
          suffix: seconds,
        },
        {
          key: 'queryRangeWorkers',
          label: t('config-editor.advanced.query-range-workers.label', 'Parallel chunks'),
          description: t(
            'config-editor.advanced.query-range-workers.description',
            'Long time ranges are split into 25-day chunks. Number of chunks fetched in parallel per query.'
          ),
          defaultValue: 10,
          min: 1,
          max: 50,
        },
        {
          key: 'maxConcurrentRequests',
          label: t('config-editor.advanced.max-concurrent-requests.label', 'Concurrent requests'),
          description: t(
            'config-editor.advanced.max-concurrent-requests.description',
            'API requests this data source can have in flight at once.'
          ),
          defaultValue: 16,
          min: 1,
          max: 100,
        },
      ],
    },
    {
      title: t('config-editor.advanced.retries.title', 'Retries and rate limiting'),
      settings: [
        {
          key: 'maxRetryAttempts',
          label: t('config-editor.advanced.max-retry-attempts.label', 'Attempts per request'),
          description: t(
            'config-editor.advanced.max-retry-attempts.description',
            'Includes the first attempt. Retries on rate limiting, 502, 503, 504 and network errors.'
          ),
          defaultValue: 3,
          min: 1,
          max: 10,
        },
        {
          key: 'maxRateLimitWaitSeconds',
          label: t('config-editor.advanced.max-rate-limit-wait-seconds.label', 'Rate-limit wait'),
          description: t(
            'config-editor.advanced.max-rate-limit-wait-seconds.description',
            'Longest wait for the rate-limit window to reset. Requests that would wait longer fail immediately.'
          ),
          defaultValue: 2,
          min: 1,
          max: 30,
          suffix: seconds,
        },
      ],
    },
    {
      title: t('config-editor.advanced.cache.title', 'Metadata cache'),
      settings: [
        {
          key: 'cacheTTLSeconds',
          label: t('config-editor.advanced.cache-ttl-seconds.label', 'Cache TTL'),
          description: t(
            'config-editor.advanced.cache-ttl-seconds.description',
            'How long metric names, labels and label values are cached.'
          ),
          defaultValue: 60,
          min: 1,
          max: 3600,
          suffix: seconds,
        },
        {
          key: 'cacheMaxEntries',
          label: t('config-editor.advanced.cache-max-entries.label', 'Cache size'),
          description: t(
            'config-editor.advanced.cache-max-entries.description',
            'Number of metadata responses kept in the cache.'
          ),
          defaultValue: 1000,
          min: 1,
          max: 100000,
          suffix: t('config-editor.advanced.unit.entries', 'entries'),
        },
      ],
    },
  ];
}

export function getAdvancedSettings(): AdvancedSetting[] {
  return getAdvancedSettingGroups().flatMap((group) => group.settings);
}

export function isValidAdvancedSetting(setting: AdvancedSetting, value?: number) {
  return value === undefined || (Number.isInteger(value) && value >= setting.min && value <= setting.max);
}

const timeIntervalPattern = /^([1-9][0-9]*(ms|[Mwdhmsy]))+$/;

export function isValidTimeInterval(value?: string): boolean {
  return value === undefined || value === '' || timeIntervalPattern.test(value.trim());
}

const accountPattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const legacyPortalPattern =
  /^(?:https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)\.logicmonitor\.com\/?|([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)\.logicmonitor\.com)$/;

export function normalizeAccount(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidAccount(value: string): boolean {
  return accountPattern.test(normalizeAccount(value));
}

export function migrateLegacyPortal(value = ''): string {
  const match = normalizeAccount(value).match(legacyPortalPattern);
  return match ? (match[1] ?? match[3]) : '';
}

export function getAccountError(value: string): string | undefined {
  const account = normalizeAccount(value);
  if (account === '' || accountPattern.test(account)) {
    return undefined;
  }
  if (/[.:/@]/.test(account)) {
    return t('config-editor.connection.account.error-full-domain', 'Enter only "acme", not the full domain');
  }
  return t(
    'config-editor.connection.account.error-invalid',
    'Use only lowercase letters, numbers and hyphens, without a leading or trailing hyphen'
  );
}

export function getAuthType(options: Settings): AuthType {
  const { authType, accessId } = options.jsonData;
  if (authType === 'bearer') {
    return 'bearer';
  }
  if (authType === 'lmv1') {
    return 'lmv1';
  }
  const secureJsonFields = options.secureJsonFields ?? {};
  const hasToken = Boolean(secureJsonFields.token);
  const hasAccessKey = Boolean(secureJsonFields.accessKey);
  return !hasToken && (accessId || hasAccessKey) ? 'lmv1' : 'bearer';
}

const getEditorStyles = (secondaryTextColor: string) => ({
  container: css({
    maxWidth: 578,
  }),
  switchField: css({
    alignItems: 'center',
  }),
  inlineFieldWithSecret: css({
    '[class$="layoutChildrenWrapper"]:first-child': {
      flexGrow: 1,
    },
  }),
  portalPreview: css({
    fontSize: '12px',
    color: secondaryTextColor,
    marginTop: '4px',
  }),
});

export const ConfigEditor = ({ options, onOptionsChange }: Props) => {
  const theme = useTheme2();
  const styles = getEditorStyles(theme.colors.text.secondary);
  const secureJsonFields = options.secureJsonFields ?? {};
  const authType = getAuthType(options);
  const authTypeOptions = getAuthTypeOptions();
  const account =
    options.jsonData.account ?? (migrateLegacyPortal(options.jsonData.portal) || migrateLegacyPortal(options.url));
  const accountError = getAccountError(account);
  const advancedSettingGroups = getAdvancedSettingGroups();
  const editorOptions: Array<ComboboxOption<QueryEditorMode>> = [
    {
      label: t('config-editor.advanced.default-editor.builder', 'Builder'),
      value: 'builder' as QueryEditorMode,
    },
    {
      label: t('config-editor.advanced.default-editor.code', 'Code'),
      value: 'code' as QueryEditorMode,
    },
  ];

  const baseJsonData = (): LogicMonitorOptions =>
    options.jsonData.account === undefined && account !== ''
      ? { ...options.jsonData, account }
      : { ...options.jsonData };

  const setJsonData = (patch: Partial<LogicMonitorOptions>) =>
    onOptionsChange({ ...options, jsonData: { ...baseJsonData(), ...patch } });

  const setSecret = (key: keyof LogicMonitorSecureOptions, value: string) =>
    onOptionsChange({
      ...options,
      jsonData: baseJsonData(),
      secureJsonData: { ...options.secureJsonData, [key]: value },
    });

  const resetSecret = (key: keyof LogicMonitorSecureOptions) =>
    onOptionsChange({
      ...options,
      jsonData: baseJsonData(),
      secureJsonFields: { ...secureJsonFields, [key]: false },
      secureJsonData: { ...options.secureJsonData, [key]: '' },
    });

  return (
    <>
      <ConfigSection title={t('config-editor.connection.title', 'Connection')} className={styles.container}>
        <Stack direction="column" gap={0.5}>
          <InlineField
            label={t('config-editor.connection.account.label', 'Account name')}
            labelWidth={PROM_CONFIG_LABEL_WIDTH}
            required
            htmlFor="lm-account"
            tooltip={t(
              'config-editor.connection.account.description',
              'The first part of your portal address. For https://acme.logicmonitor.com, enter acme.'
            )}
            disabled={options.readOnly}
            invalid={Boolean(accountError)}
            error={accountError}
          >
            <Input
              id="lm-account"
              width={40}
              placeholder={t('config-editor.connection.account.placeholder', 'acme')}
              suffix=".logicmonitor.com"
              value={account}
              onChange={(e) => setJsonData({ account: e.currentTarget.value })}
              onBlur={() => {
                const normalized = normalizeAccount(account);
                if (isValidAccount(normalized) && (normalized !== account || options.jsonData.account === undefined)) {
                  setJsonData({ account: normalized });
                }
              }}
            />
          </InlineField>
          {isValidAccount(account) && (
            <div className={styles.portalPreview}>
              {`${t('config-editor.connection.portal-url', 'Portal URL:')} https://${normalizeAccount(account)}.logicmonitor.com`}
            </div>
          )}
        </Stack>
      </ConfigSection>

      <Divider spacing={4} />

      <ConfigSection
        title={t('config-editor.auth.title', 'Authentication')}
        description={t(
          'config-editor.auth.description',
          'Create an API token in LogicMonitor under Settings > Users and Roles > API Tokens.'
        )}
        className={styles.container}
      >
        <Stack direction="column" gap={0.5}>
          <InlineField
            label={t('config-editor.auth.method.label', 'Authentication method')}
            labelWidth={PROM_CONFIG_LABEL_WIDTH}
            tooltip={authTypeOptions.find((option) => option.value === authType)?.description}
            disabled={options.readOnly}
          >
            <RadioButtonGroup<AuthType>
              options={authTypeOptions.map(({ label, value }) => ({ label, value }))}
              value={authType}
              onChange={(value) => setJsonData({ authType: value })}
            />
          </InlineField>
          {authType === 'bearer' ? (
            <InlineField
              label={t('config-editor.auth.token.label', 'Bearer token')}
              labelWidth={PROM_CONFIG_LABEL_WIDTH}
              required
              htmlFor="lm-token"
              tooltip={t(
                'config-editor.auth.token.description',
                'The bearer token shown when the API token was created.'
              )}
              disabled={options.readOnly}
              className={styles.inlineFieldWithSecret}
            >
              <SecretInput
                id="lm-token"
                width={40}
                isConfigured={Boolean(secureJsonFields.token)}
                value={options.secureJsonData?.token ?? ''}
                onChange={(e) => setSecret('token', e.currentTarget.value)}
                onReset={() => resetSecret('token')}
              />
            </InlineField>
          ) : (
            <>
              <InlineField
                label={t('config-editor.auth.access-id.label', 'Access ID')}
                labelWidth={PROM_CONFIG_LABEL_WIDTH}
                required
                htmlFor="lm-access-id"
                tooltip={t('config-editor.auth.access-id.description', 'The access ID of the LMv1 API token.')}
                disabled={options.readOnly}
              >
                <Input
                  id="lm-access-id"
                  width={40}
                  value={options.jsonData.accessId ?? ''}
                  onChange={(e) => setJsonData({ accessId: e.currentTarget.value })}
                />
              </InlineField>
              <InlineField
                label={t('config-editor.auth.access-key.label', 'Access key')}
                labelWidth={PROM_CONFIG_LABEL_WIDTH}
                required
                htmlFor="lm-access-key"
                tooltip={t('config-editor.auth.access-key.description', 'The access key of the LMv1 API token.')}
                disabled={options.readOnly}
                className={styles.inlineFieldWithSecret}
              >
                <SecretInput
                  id="lm-access-key"
                  width={40}
                  isConfigured={Boolean(secureJsonFields.accessKey)}
                  value={options.secureJsonData?.accessKey ?? ''}
                  onChange={(e) => setSecret('accessKey', e.currentTarget.value)}
                  onReset={() => resetSecret('accessKey')}
                />
              </InlineField>
            </>
          )}
        </Stack>
      </ConfigSection>

      {config.secureSocksDSProxyEnabled && (
        <>
          <Divider spacing={4} />
          <SecureSocksProxySettings options={options} onOptionsChange={onOptionsChange} />
        </>
      )}

      <Divider spacing={4} />

      <ConfigSection
        title={t('config-editor.advanced-settings.title', 'Advanced settings')}
        description={t(
          'config-editor.advanced-settings.description',
          'Additional settings are optional settings that can be configured for more control over your data source.'
        )}
      >
        {advancedSettingGroups.map((group) => (
          <ConfigSubSection key={group.title} title={group.title} className={styles.container}>
            <Box marginBottom={5}>
              <Stack direction="column" gap={0.5}>
                {group.settings.map((setting) => {
                  const value = options.jsonData[setting.key];
                  const tooltip = [
                    setting.description,
                    t('config-editor.advanced.default', 'Default: {{value}}.', {
                      value: setting.suffix ? `${setting.defaultValue} ${setting.suffix}` : setting.defaultValue,
                    }),
                  ].join(' ');
                  return (
                    <InlineField
                      key={setting.key}
                      label={setting.label}
                      labelWidth={PROM_CONFIG_LABEL_WIDTH}
                      htmlFor={`lm-${setting.key}`}
                      tooltip={tooltip}
                      disabled={options.readOnly}
                      invalid={!isValidAdvancedSetting(setting, value)}
                      error={t(
                        'config-editor.advanced.setting-error',
                        'Enter a whole number between {{min}} and {{max}}.',
                        {
                          min: setting.min,
                          max: setting.max,
                        }
                      )}
                    >
                      <Input
                        id={`lm-${setting.key}`}
                        type="number"
                        width={40}
                        min={setting.min}
                        max={setting.max}
                        step={1}
                        placeholder={String(setting.defaultValue)}
                        value={value ?? ''}
                        onChange={(e) => {
                          const raw = e.currentTarget.value;
                          setJsonData({ [setting.key]: raw === '' ? undefined : Number(raw) });
                        }}
                      />
                    </InlineField>
                  );
                })}
              </Stack>
            </Box>
          </ConfigSubSection>
        ))}

        <ConfigSubSection
          title={t('config-editor.advanced.interval-behaviour.title', 'Interval behaviour')}
          className={styles.container}
        >
          <Box marginBottom={5}>
            <Stack direction="column" gap={0.5}>
              <InlineField
                label={t('config-editor.advanced.time-interval.label', 'Scrape interval')}
                labelWidth={PROM_CONFIG_LABEL_WIDTH}
                htmlFor="lm-timeInterval"
                tooltip={t(
                  'config-editor.advanced.time-interval.description',
                  'Typical metric export or scrape interval (for example 60s for standard OpenTelemetry SDKs). Sets the default minimum step and $__rate_interval. Default: 15s.'
                )}
                disabled={options.readOnly}
                invalid={!isValidTimeInterval(options.jsonData.timeInterval)}
                error={t(
                  'config-editor.advanced.time-interval.error',
                  'Enter a positive duration using units ms, s, m, h, d, w, M or y (for example 60s or 1m).'
                )}
              >
                <Input
                  id="lm-timeInterval"
                  width={40}
                  spellCheck={false}
                  placeholder={t('config-editor.advanced.time-interval.placeholder', '15s')}
                  value={options.jsonData.timeInterval ?? ''}
                  onChange={(e) => {
                    const raw = e.currentTarget.value;
                    setJsonData({ timeInterval: raw === '' ? undefined : raw });
                  }}
                  onBlur={() => {
                    const current = options.jsonData.timeInterval;
                    if (current !== undefined) {
                      const trimmed = current.trim();
                      if (trimmed !== current) {
                        setJsonData({ timeInterval: trimmed === '' ? undefined : trimmed });
                      }
                    }
                  }}
                />
              </InlineField>
            </Stack>
          </Box>
        </ConfigSubSection>

        <ConfigSubSection
          title={t('config-editor.advanced.query-editor.title', 'Query editor')}
          className={styles.container}
        >
          <Box marginBottom={5}>
            <Stack direction="column" gap={0.5}>
              <InlineField
                label={t('config-editor.advanced.default-editor.label', 'Default editor')}
                labelWidth={PROM_CONFIG_LABEL_WIDTH}
                htmlFor="lm-defaultEditor"
                tooltip={t(
                  'config-editor.advanced.default-editor.description',
                  'Set default editor option for all users of this data source. Default: Builder.'
                )}
                disabled={options.readOnly}
              >
                <Combobox<QueryEditorMode>
                  id="lm-defaultEditor"
                  width={40}
                  options={editorOptions}
                  value={(options.jsonData.defaultEditor ?? 'builder') as QueryEditorMode}
                  onChange={(option) => setJsonData({ defaultEditor: option.value })}
                />
              </InlineField>
              <InlineField
                label={t('config-editor.advanced.disable-metrics-lookup.label', 'Disable metrics lookup')}
                labelWidth={PROM_CONFIG_LABEL_WIDTH}
                htmlFor="lm-disableMetricsLookup"
                tooltip={t(
                  'config-editor.advanced.disable-metrics-lookup.description',
                  "Checking this option will disable the metrics chooser and metric/label support in the query field's autocomplete."
                )}
                disabled={options.readOnly}
                className={styles.switchField}
              >
                <Switch
                  id="lm-disableMetricsLookup"
                  value={Boolean(options.jsonData.disableMetricsLookup)}
                  onChange={(e) => setJsonData({ disableMetricsLookup: e.currentTarget.checked })}
                />
              </InlineField>
            </Stack>
          </Box>
        </ConfigSubSection>
      </ConfigSection>
    </>
  );
};
