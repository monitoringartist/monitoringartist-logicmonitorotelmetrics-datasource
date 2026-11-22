# Changelog

## [1.0.0](https://github.com/monitoringartist/monitoringartist-logicmonitorotelmetrics-datasource/releases/tag/v1.0.0) (2026-11-29)

**Implemented enhancements:**

- Initial release of the LogicMonitor OTel Metrics data source plugin for Grafana.
- PromQL instant and range queries via the standard Prometheus query editor (builder and code modes), Explore, dashboards, template variables, and ad hoc filters.
- Grafana-managed alerting and dashboard PromQL annotations support.
- Bearer token and LMv1 (HMAC-SHA256 signed) authentication with Private Data Source Connect (PDC) / secure SOCKS proxy support.
- Automatic 25-day range chunking for queries and metadata beyond LogicMonitor's 30-day per-request limit, with configurable concurrency, retries, rate-limit handling (`X-Rate-Limit-*`), and metadata caching.
- Configurable OTel scrape/export interval (`timeInterval`), default query editor mode (`defaultEditor`), and metrics lookup toggle (`disableMetricsLookup`).
