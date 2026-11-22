package datasource

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	sdkhttpclient "github.com/grafana/grafana-plugin-sdk-go/backend/httpclient"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/config"
	promlib "github.com/grafana/grafana-prometheus-datasource/pkg/promlib"

	"github.com/monitoringartist/monitoringartist-logicmonitorotelmetrics-datasource/pkg/lm"
	"github.com/monitoringartist/monitoringartist-logicmonitorotelmetrics-datasource/pkg/lmadapter"
)

var defaultHTTPClientProvider = sdkhttpclient.NewProvider()

// NewDatasource creates the datasource with upstream Prometheus processing and
// a narrow LogicMonitor HTTP-translation middleware.
func NewDatasource(_ context.Context, settings backend.DataSourceInstanceSettings) (instancemgmt.Instance, error) {
	plog := backend.Logger
	plog.Debug("Initializing")
	var shared *lm.SharedState
	if cfg, err := lm.NewConfigFromSettings(settings); err == nil {
		shared = lm.NewSharedState(cfg)
	}
	return &Datasource{
		Service: promlib.NewService(defaultHTTPClientProvider, plog, lmadapter.ExtendOptionsWithSharedState(shared)),
	}, nil
}

type Datasource struct {
	Service *promlib.Service
}

// Dispose cleans up datasource instance resources when settings change or the instance is evicted.
func (d *Datasource) Dispose() {
	if d.Service != nil {
		d.Service.Dispose()
	}
}

func (d *Datasource) QueryData(ctx context.Context, req *backend.QueryDataRequest) (*backend.QueryDataResponse, error) {
	ctx = d.contextualMiddlewares(ctx)
	request := *req
	request.PluginContext = withPrometheusURL(request.PluginContext)
	res, err := d.Service.QueryData(ctx, &request)
	if res != nil {
		for refID, dr := range res.Responses {
			if dr.Error == nil {
				continue
			}
			var lmErr *lm.Error
			if errors.As(dr.Error, &lmErr) && !lmErr.Downstream() {
				dr.ErrorSource = backend.ErrorSourcePlugin
				dr.Status = backend.StatusInternal
				res.Responses[refID] = dr
			}
		}
	}
	return res, err
}

func (d *Datasource) CallResource(ctx context.Context, req *backend.CallResourceRequest, sender backend.CallResourceResponseSender) error {
	ctx = d.contextualMiddlewares(ctx)
	request := *req
	request.PluginContext = withPrometheusURL(request.PluginContext)
	return d.Service.CallResource(ctx, &request, sender)
}

func (d *Datasource) CheckHealth(ctx context.Context, req *backend.CheckHealthRequest) (*backend.CheckHealthResult, error) {
	if settings := req.PluginContext.DataSourceInstanceSettings; settings != nil {
		cfg, err := lm.NewConfigFromSettings(*settings)
		if err != nil {
			return &backend.CheckHealthResult{
				Status:  backend.HealthStatusError,
				Message: settingsErrorMessage(err),
			}, nil
		}
		if err := cfg.Validate(); err != nil {
			return &backend.CheckHealthResult{
				Status:  backend.HealthStatusError,
				Message: err.Error(),
			}, nil
		}
	}
	ctx = d.contextualMiddlewares(ctx)
	tracker := &lm.HealthCheckTracker{}
	ctx = lm.WithHealthCheckTracker(ctx, tracker)

	request := *req
	request.PluginContext = withPrometheusURL(request.PluginContext)
	res, err := d.Service.CheckHealth(ctx, &request)
	return formatHealthCheckResult(res, err, tracker)
}

func formatHealthCheckResult(res *backend.CheckHealthResult, err error, tracker *lm.HealthCheckTracker) (*backend.CheckHealthResult, error) {
	if err != nil {
		base := fmt.Sprintf("%s - There was an error returned querying the LogicMonitor API", err.Error())
		if tracker != nil && tracker.ErrorMessage() != "" {
			errMsg := strings.Trim(tracker.ErrorMessage(), `".`)
			return &backend.CheckHealthResult{
				Status:  backend.HealthStatusError,
				Message: appendServerVersion(fmt.Sprintf(`%s: "%s".`, base, errMsg), tracker),
			}, nil
		}
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: appendServerVersion(base+".", tracker),
		}, nil
	}
	if res == nil {
		return &backend.CheckHealthResult{
			Status:  backend.HealthStatusError,
			Message: appendServerVersion("There was an error returned querying the LogicMonitor API.", tracker),
		}, nil
	}

	res.Message = replacePrometheus(res.Message)

	if res.Status != backend.HealthStatusOk && tracker != nil && tracker.ErrorMessage() != "" {
		errMsg := strings.Trim(tracker.ErrorMessage(), `".`)
		base := strings.TrimSuffix(res.Message, ".")
		if !strings.Contains(base, errMsg) {
			res.Message = fmt.Sprintf(`%s: "%s".`, base, errMsg)
		}
	}

	res.Message = appendServerVersion(res.Message, tracker)
	return res, nil
}

func appendServerVersion(msg string, tracker *lm.HealthCheckTracker) string {
	if tracker == nil {
		return msg
	}
	version := strings.TrimSpace(tracker.ServerVersion())
	if version == "" {
		return msg
	}
	if !strings.HasSuffix(msg, ".") {
		msg += "."
	}
	return fmt.Sprintf("%s Detected LogicMonitor version: %s.", msg, version)
}

func replacePrometheus(msg string) string {
	msg = strings.ReplaceAll(msg, "Prometheus API", "LogicMonitor API")
	msg = strings.ReplaceAll(msg, "prometheus API", "LogicMonitor API")
	msg = strings.ReplaceAll(msg, "Prometheus", "LogicMonitor")
	msg = strings.ReplaceAll(msg, "prometheus", "LogicMonitor")
	return msg
}

func settingsErrorMessage(err error) string {
	var accountErr *lm.InvalidAccountError
	if !errors.As(err, &accountErr) {
		return fmt.Sprintf("Could not load the data source settings: %s", err.Error())
	}
	if accountErr.Value == "" {
		return `LogicMonitor account is not configured. Enter only the account name, e.g. "acme" for https://acme.logicmonitor.com.`
	}
	if strings.ContainsAny(accountErr.Value, ".:/@") {
		return fmt.Sprintf(`Invalid LogicMonitor account %q. Enter only "acme", not the full domain "acme.logicmonitor.com".`, accountErr.Value)
	}
	return fmt.Sprintf("Invalid LogicMonitor account %q. Use only lowercase letters, numbers and hyphens, without a leading or trailing hyphen.", accountErr.Value)
}

func (d *Datasource) ValidateAdmission(ctx context.Context, req *backend.AdmissionRequest) (*backend.ValidationResponse, error) {
	settings, _, err := parseAdmissionRequest(req)
	if err != nil {
		return &backend.ValidationResponse{
			Allowed: false,
			Result:  badRequestStatus(fmt.Sprintf("Could not parse admission request: %s", err.Error())),
		}, nil
	}
	if settings != nil {
		cfg, err := lm.NewConfigFromSettings(*settings)
		if err != nil {
			return &backend.ValidationResponse{Allowed: false, Result: badRequestStatus(settingsErrorMessage(err))}, nil
		}
		if err := cfg.Validate(); err != nil {
			return &backend.ValidationResponse{Allowed: false, Result: badRequestStatus(err.Error())}, nil
		}
	}
	return &backend.ValidationResponse{Allowed: true}, nil
}

func (d *Datasource) MutateAdmission(ctx context.Context, req *backend.AdmissionRequest) (*backend.MutationResponse, error) {
	settings, isProto, err := parseAdmissionRequest(req)
	if err != nil {
		return &backend.MutationResponse{
			Allowed: false,
			Result:  badRequestStatus(fmt.Sprintf("Could not parse admission request: %s", err.Error())),
		}, nil
	}
	if settings == nil {
		return &backend.MutationResponse{Allowed: true, ObjectBytes: req.ObjectBytes}, nil
	}

	cfg, err := lm.NewConfigFromSettings(*settings)
	if err != nil {
		return &backend.MutationResponse{Allowed: false, Result: badRequestStatus(settingsErrorMessage(err))}, nil
	}
	if err := cfg.Validate(); err != nil {
		return &backend.MutationResponse{Allowed: false, Result: badRequestStatus(err.Error())}, nil
	}

	if len(req.ObjectBytes) == 0 {
		return &backend.MutationResponse{Allowed: true}, nil
	}

	mutatedBytes, err := mutateAdmissionBytes(req.ObjectBytes, settings, cfg.Account, isProto)
	if err != nil {
		return nil, err
	}
	return &backend.MutationResponse{
		Allowed:     true,
		ObjectBytes: mutatedBytes,
	}, nil
}

func badRequestStatus(msg string) *backend.StatusResult {
	return &backend.StatusResult{
		Status:  "Failure",
		Message: msg,
		Reason:  "BadRequest",
		Code:    http.StatusBadRequest,
	}
}

func parseAdmissionRequest(req *backend.AdmissionRequest) (*backend.DataSourceInstanceSettings, bool, error) {
	if len(req.ObjectBytes) == 0 {
		return req.PluginContext.DataSourceInstanceSettings, false, nil
	}

	trimmed := bytes.TrimSpace(req.ObjectBytes)
	if len(trimmed) > 0 && trimmed[0] == '{' {
		var obj struct {
			URL            string            `json:"url"`
			JSONData       json.RawMessage   `json:"jsonData"`
			SecureJSONData map[string]string `json:"secureJsonData"`
			Spec           *struct {
				URL            string            `json:"url"`
				JSONData       json.RawMessage   `json:"jsonData"`
				SecureJSONData map[string]string `json:"secureJsonData"`
			} `json:"spec"`
		}
		if err := json.Unmarshal(trimmed, &obj); err != nil {
			return nil, false, err
		}
		s := backend.DataSourceInstanceSettings{
			URL:                     obj.URL,
			JSONData:                obj.JSONData,
			DecryptedSecureJSONData: obj.SecureJSONData,
		}
		if obj.Spec != nil {
			if s.URL == "" {
				s.URL = obj.Spec.URL
			}
			if len(s.JSONData) == 0 {
				s.JSONData = obj.Spec.JSONData
			}
			if len(s.DecryptedSecureJSONData) == 0 {
				s.DecryptedSecureJSONData = obj.Spec.SecureJSONData
			}
		}
		if len(s.JSONData) > 0 || len(s.DecryptedSecureJSONData) > 0 || s.URL != "" {
			return &s, false, nil
		}
		if req.PluginContext.DataSourceInstanceSettings != nil {
			return req.PluginContext.DataSourceInstanceSettings, false, nil
		}
		return &s, false, nil
	}

	expected := (&backend.DataSourceInstanceSettings{}).GVK()
	if req.Kind.Kind != "" && (req.Kind.Kind != expected.Kind || req.Kind.Group != expected.Group) {
		return nil, false, fmt.Errorf("unexpected admission kind %s.%s", req.Kind.Group, req.Kind.Kind)
	}

	settings, err := backend.DataSourceInstanceSettingsFromProto(req.ObjectBytes, req.PluginContext.PluginID)
	if err != nil {
		return nil, false, err
	}
	if settings != nil && settings.APIVersion != "" && settings.APIVersion != "v0alpha1" {
		return nil, true, fmt.Errorf("expected apiVersion: v0alpha1, found: %s", settings.APIVersion)
	}
	return settings, true, nil
}

func mutateAdmissionBytes(raw []byte, settings *backend.DataSourceInstanceSettings, normalizedAccount string, isProto bool) ([]byte, error) {
	if isProto {
		updated := *settings
		updated.JSONData = withNormalizedAccountJSON(updated.JSONData, normalizedAccount)
		return backend.DataSourceInstanceSettingsToProtoBytes(&updated)
	}

	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		return raw, nil
	}
	if rawSpec, hasSpec := doc["spec"]; hasSpec {
		var spec map[string]json.RawMessage
		if err := json.Unmarshal(rawSpec, &spec); err == nil {
			spec["jsonData"] = withNormalizedAccountJSON(spec["jsonData"], normalizedAccount)
			if encodedSpec, err := json.Marshal(spec); err == nil {
				doc["spec"] = encodedSpec
			}
		}
	} else {
		doc["jsonData"] = withNormalizedAccountJSON(doc["jsonData"], normalizedAccount)
	}
	encoded, err := json.Marshal(doc)
	if err != nil {
		return raw, nil
	}
	return encoded, nil
}

func withNormalizedAccountJSON(raw json.RawMessage, account string) json.RawMessage {
	var data map[string]interface{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &data)
	}
	if data == nil {
		data = make(map[string]interface{})
	}
	data["account"] = account
	encoded, err := json.Marshal(data)
	if err != nil {
		return raw
	}
	return encoded
}

// promlib constructs requests from datasource settings and requires a valid
// URL even though LogicMonitor's endpoint is selected by the adapter. Preserve
// a configured URL; only supply a non-routable placeholder when it is absent.
func withPrometheusURL(pluginContext backend.PluginContext) backend.PluginContext {
	settings := pluginContext.DataSourceInstanceSettings
	if settings == nil || settings.URL != "" {
		return pluginContext
	}
	settingsCopy := *settings
	settingsCopy.URL = "http://prometheus.invalid"
	pluginContext.DataSourceInstanceSettings = &settingsCopy
	return pluginContext
}

func (d *Datasource) contextualMiddlewares(ctx context.Context) context.Context {
	cfg := config.GrafanaConfigFromContext(ctx)
	middlewares := []sdkhttpclient.Middleware{
		sdkhttpclient.ResponseLimitMiddleware(cfg.ResponseLimit()),
	}
	return sdkhttpclient.WithContextualMiddleware(ctx, middlewares...)
}
