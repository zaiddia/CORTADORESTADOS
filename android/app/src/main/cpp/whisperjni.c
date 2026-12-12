// Puente JNI mínimo hacia whisper.cpp: carga el modelo, transcribe audio PCM de 16 kHz y devuelve palabras con tiempos.
#include <jni.h>
#include <android/log.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include "whisper.h"

#define TAG "CortadorWhisper"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)

static volatile int g_abort = 0;

struct prog_ctx { JNIEnv *env; jobject cb; jmethodID mid; };

static void on_progress(struct whisper_context *ctx, struct whisper_state *st, int progress, void *user) {
  (void)ctx; (void)st;
  struct prog_ctx *p = (struct prog_ctx *)user;
  if (p && p->cb && p->mid) (*p->env)->CallVoidMethod(p->env, p->cb, p->mid, (jint)progress);
}
static bool on_abort(void *user) { (void)user; return g_abort != 0; }
static bool on_encoder_begin(struct whisper_context *ctx, struct whisper_state *st, void *user) { (void)ctx; (void)st; (void)user; return g_abort == 0; }

JNIEXPORT jlong JNICALL Java_co_cortador_estados_WhisperNative_init(JNIEnv *env, jclass cls, jstring jpath) {
  (void)cls;
  const char *path = (*env)->GetStringUTFChars(env, jpath, NULL);
  struct whisper_context_params cp = whisper_context_default_params();
  cp.use_gpu = false;
  cp.flash_attn = true;
  struct whisper_context *ctx = whisper_init_from_file_with_params(path, cp);
  (*env)->ReleaseStringUTFChars(env, jpath, path);
  return (jlong)(intptr_t)ctx;
}

JNIEXPORT void JNICALL Java_co_cortador_estados_WhisperNative_free(JNIEnv *env, jclass cls, jlong h) {
  (void)env; (void)cls;
  if (h) whisper_free((struct whisper_context *)(intptr_t)h);
}

JNIEXPORT void JNICALL Java_co_cortador_estados_WhisperNative_abort(JNIEnv *env, jclass cls, jboolean on) {
  (void)env; (void)cls; g_abort = on ? 1 : 0;
}

JNIEXPORT jstring JNICALL Java_co_cortador_estados_WhisperNative_info(JNIEnv *env, jclass cls) {
  (void)cls; return (*env)->NewStringUTF(env, whisper_print_system_info());
}

// Escapa texto para JSON.
static void jstr(char **buf, size_t *len, size_t *cap, const char *s) {
  for (; *s; s++) {
    if (*len + 8 >= *cap) { *cap *= 2; *buf = realloc(*buf, *cap); }
    unsigned char c = (unsigned char)*s;
    if (c == '"' || c == '\\') { (*buf)[(*len)++] = '\\'; (*buf)[(*len)++] = c; }
    else if (c < 0x20) { *len += sprintf(*buf + *len, "\\u%04x", c); }
    else (*buf)[(*len)++] = c;
  }
}

// Devuelve JSON en UTF-8 (como bytes, para no romper tildes ni emojis): {"words":[{"w":"hola","s":0.12,"e":0.40},...],"lang":"es"}
JNIEXPORT jbyteArray JNICALL Java_co_cortador_estados_WhisperNative_transcribe(JNIEnv *env, jclass cls, jlong h, jfloatArray jpcm,
    jstring jlang, jint threads, jstring jvad, jobject cb) {
  (void)cls;
  struct whisper_context *ctx = (struct whisper_context *)(intptr_t)h;
  if (!ctx) return NULL;
  g_abort = 0;
  jsize n = (*env)->GetArrayLength(env, jpcm);
  jfloat *pcm = (*env)->GetFloatArrayElements(env, jpcm, NULL);
  const char *lang = jlang ? (*env)->GetStringUTFChars(env, jlang, NULL) : NULL;
  const char *vad = jvad ? (*env)->GetStringUTFChars(env, jvad, NULL) : NULL;

  struct whisper_full_params p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
  p.n_threads = threads > 0 ? threads : 4;
  p.print_progress = false; p.print_realtime = false; p.print_timestamps = false; p.print_special = false;
  p.token_timestamps = true;
  p.max_len = 1;           // un segmento por palabra
  p.split_on_word = true;
  p.suppress_nst = true;   // sin «[Música]», «(risas)», etc.
  p.no_context = true;
  p.language = (lang && strcmp(lang, "auto") != 0) ? lang : "auto";
  p.detect_language = false;
  if (vad && vad[0]) { p.vad = true; p.vad_model_path = vad; }

  struct prog_ctx pc = { env, cb, NULL };
  if (cb) { jclass k = (*env)->GetObjectClass(env, cb); pc.mid = (*env)->GetMethodID(env, k, "onProgress", "(I)V"); }
  p.progress_callback = on_progress; p.progress_callback_user_data = &pc;
  p.abort_callback = on_abort; p.abort_callback_user_data = NULL;
  p.encoder_begin_callback = on_encoder_begin; p.encoder_begin_callback_user_data = NULL;

  int rc = whisper_full(ctx, p, pcm, n);
  (*env)->ReleaseFloatArrayElements(env, jpcm, pcm, JNI_ABORT);

  jbyteArray out = NULL;
  if (rc == 0 && !g_abort) {
    size_t cap = 4096, len = 0; char *buf = malloc(cap);
    len += sprintf(buf, "{\"words\":[");
    int ns = whisper_full_n_segments(ctx), first = 1;
    for (int i = 0; i < ns; i++) {
      const char *t = whisper_full_get_segment_text(ctx, i);
      while (*t == ' ') t++;
      if (!*t) continue;
      long t0 = whisper_full_get_segment_t0(ctx, i), t1 = whisper_full_get_segment_t1(ctx, i);
      if (len + 64 >= cap) { cap *= 2; buf = realloc(buf, cap); }
      len += sprintf(buf + len, "%s{\"w\":\"", first ? "" : ","); first = 0;
      jstr(&buf, &len, &cap, t);
      if (len + 64 >= cap) { cap *= 2; buf = realloc(buf, cap); }
      len += sprintf(buf + len, "\",\"s\":%.2f,\"e\":%.2f}", t0 / 100.0, t1 / 100.0);
    }
    int lid = whisper_full_lang_id(ctx);
    if (len + 64 >= cap) { cap *= 2; buf = realloc(buf, cap); }
    len += sprintf(buf + len, "],\"lang\":\"%s\"}", lid >= 0 ? whisper_lang_str(lid) : "");
    buf[len] = 0;
    out = (*env)->NewByteArray(env, (jsize)len);
    (*env)->SetByteArrayRegion(env, out, 0, (jsize)len, (const jbyte *)buf);
    free(buf);
  }
  if (lang) (*env)->ReleaseStringUTFChars(env, jlang, lang);
  if (vad) (*env)->ReleaseStringUTFChars(env, jvad, vad);
  return out;
}
