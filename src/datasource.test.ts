import { type DataQueryRequest, type DataSourceInstanceSettings } from '@grafana/data';
import { type PromOptions, type PromQuery } from '@grafana/prometheus';

import { LogicMonitorDatasource } from './datasource';

function createDatasource(jsonData: PromOptions = {}) {
  return new LogicMonitorDatasource({ jsonData } as DataSourceInstanceSettings<PromOptions>);
}

describe('LogicMonitorDatasource', () => {
  it('disables recording rules and search API even when jsonData enables them', () => {
    const ds = createDatasource({ disableRecordingRules: false, enableSearchApi: true });
    expect(ds.disableRecordingRules).toBe(true);
    expect(ds.enableSearchApi).toBe(false);
  });

  it('provides PromQL annotation support', () => {
    const ds = createDatasource();
    expect(ds.annotations).toBeDefined();
    expect(ds.annotations?.QueryEditor).toBeDefined();
  });

  it('disables exemplars and ignores exemplar trace ID destinations', async () => {
    const ds = createDatasource({ exemplarTraceIdDestinations: [{ name: 'traceID', datasourceUid: 'tempo' }] });
    expect(ds.exemplarsAvailable).toBe(false);
    expect(ds.exemplarTraceIdDestinations).toBeUndefined();
    await ds.init();
    expect(ds.exemplarsAvailable).toBe(false);
  });

  it('never runs exemplar queries', () => {
    const target = { refId: 'A', expr: 'up', exemplar: true } as PromQuery;
    const request = { targets: [target] } as DataQueryRequest<PromQuery>;
    expect(createDatasource().shouldRunExemplarQuery(target, request)).toBe(false);
  });
});
