/* Linux process-local guard; no credential, network, or global sysctl access. */
#include <node_api.h>
#include <sys/prctl.h>

static napi_value enforce(napi_env env, napi_callback_info info) {
  (void)info;
  if (prctl(PR_SET_DUMPABLE, 0L, 0L, 0L, 0L) != 0 ||
      prctl(PR_GET_DUMPABLE, 0L, 0L, 0L, 0L) != 0) {
    napi_throw_error(env, NULL, "TASK200_PROCESS_DUMPABLE");
    return NULL;
  }
  napi_value out;
  if (napi_create_int32(env, 0, &out) != napi_ok) return NULL;
  return out;
}
NAPI_MODULE_INIT() {
  napi_value guard;
  if (napi_create_function(env, "enforce", 7, enforce, NULL, &guard) != napi_ok ||
      napi_set_named_property(env, exports, "enforce", guard) != napi_ok) return NULL;
  return exports;
}
