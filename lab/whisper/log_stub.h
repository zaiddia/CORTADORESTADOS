#include <stdio.h>
#define ANDROID_LOG_INFO 4
#define __android_log_print(l,t,...) fprintf(stderr, __VA_ARGS__)
