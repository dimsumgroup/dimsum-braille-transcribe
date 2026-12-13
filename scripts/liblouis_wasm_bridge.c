#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten/emscripten.h>
#include "liblouis.h"

static char last_log_message[1024] = {0};

static void wasm_log_callback(logLevels level, const char *message) {
  if (level >= LOU_LOG_WARN && message != NULL) {
    strncpy(last_log_message, message, sizeof(last_log_message) - 1);
    last_log_message[sizeof(last_log_message) - 1] = '\0';
  }
}

EMSCRIPTEN_KEEPALIVE
void lou_wasm_init(const char *data_path) {
  lou_registerLogCallback(wasm_log_callback);
  if (data_path != NULL && data_path[0] != '\0') {
    lou_setDataPath(data_path);
  }
}

EMSCRIPTEN_KEEPALIVE
const char *lou_wasm_version(void) {
  return lou_version();
}

EMSCRIPTEN_KEEPALIVE
const char *lou_wasm_last_error(void) {
  return last_log_message;
}

EMSCRIPTEN_KEEPALIVE
void lou_wasm_clear_error(void) {
  last_log_message[0] = '\0';
}

EMSCRIPTEN_KEEPALIVE
int lou_wasm_check_table(const char *table_list) {
  return lou_checkTable(table_list);
}

EMSCRIPTEN_KEEPALIVE
void lou_wasm_free(void) {
  lou_free();
}

EMSCRIPTEN_KEEPALIVE
int lou_wasm_translate(
    const char *table_list,
    const uint32_t *inbuf,
    int inlen,
    uint32_t *outbuf,
    int *outlen,
    int mode) {
  int max_out = *outlen;
  int in_count = inlen;
  int out_count = max_out;
  int ok = lou_translateString(
      table_list,
      (const widechar *)inbuf,
      &in_count,
      (widechar *)outbuf,
      &out_count,
      NULL,
      NULL,
      mode);
  if (ok && in_count < inlen) {
    /* Signal truncation by saturating *outlen so callers grow the output buffer and retry. */
    *outlen = max_out;
  } else {
    *outlen = out_count;
  }
  return ok;
}

EMSCRIPTEN_KEEPALIVE
int lou_wasm_back_translate(
    const char *table_list,
    const uint32_t *inbuf,
    int inlen,
    uint32_t *outbuf,
    int *outlen,
    int mode) {
  int max_out = *outlen;
  int in_count = inlen;
  int out_count = max_out;
  int ok = lou_backTranslateString(
      table_list,
      (const widechar *)inbuf,
      &in_count,
      (widechar *)outbuf,
      &out_count,
      NULL,
      NULL,
      mode);
  if (ok && in_count < inlen) {
    /* Signal truncation by saturating *outlen so callers grow the output buffer and retry. */
    *outlen = max_out;
  } else {
    *outlen = out_count;
  }
  return ok;
}
