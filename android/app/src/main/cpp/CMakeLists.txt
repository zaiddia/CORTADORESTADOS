# Subtítulos con Whisper en el procesador del teléfono (whisper.cpp).
# Se compilan dos variantes para 64 bits: una para procesadores modernos (ARMv8.2 con dotprod/fp16, mucho más rápida)
# y otra genérica para procesadores antiguos (ARMv8.0, p. ej. Cortex-A53/A73). Java elige la que el teléfono soporta.
cmake_minimum_required(VERSION 3.22.1)
project(cortador_whisper C CXX)
include(ExternalProject)

set(WSRC ${CMAKE_CURRENT_SOURCE_DIR}/whisper.cpp)
if(NOT EXISTS ${WSRC}/include/whisper.h)
  message(FATAL_ERROR "Falta whisper.cpp en ${WSRC} (el flujo de compilación lo descarga)")
endif()

function(whisper_variant name arch)
  # whisper.cpp escribe un archivo en su carpeta al configurarse: las variantes se compilan una tras otra
  set(after "")
  if(DEFINED WH_LAST)
    set(after DEPENDS ${WH_LAST})
  endif()
  set(pre ${CMAKE_BINARY_DIR}/wv_${name})
  set(B ${pre}/build)
  set(LIBS ${B}/src/libwhisper.a ${B}/ggml/src/libggml.a ${B}/ggml/src/libggml-cpu.a ${B}/ggml/src/libggml-base.a)
  ExternalProject_Add(wh_${name}
    SOURCE_DIR ${WSRC}
    BINARY_DIR ${B}
    CMAKE_GENERATOR ${CMAKE_GENERATOR}
    CMAKE_ARGS
      -DCMAKE_TOOLCHAIN_FILE=${CMAKE_TOOLCHAIN_FILE}
      -DANDROID_ABI=${ANDROID_ABI}
      -DANDROID_PLATFORM=${ANDROID_PLATFORM}
      -DANDROID_STL=c++_static
      -DCMAKE_MAKE_PROGRAM=${CMAKE_MAKE_PROGRAM}
      -DCMAKE_BUILD_TYPE=Release
      -DCMAKE_POSITION_INDEPENDENT_CODE=ON
      -DBUILD_SHARED_LIBS=OFF
      -DGGML_NATIVE=OFF
      -DGGML_OPENMP=OFF
      -DGGML_BACKEND_DL=OFF
      -DGGML_LLAMAFILE=OFF
      -DWHISPER_BUILD_EXAMPLES=OFF
      -DWHISPER_BUILD_TESTS=OFF
      -DWHISPER_BUILD_SERVER=OFF
      ${arch}
    INSTALL_COMMAND ""
    ${after}
    BUILD_BYPRODUCTS ${LIBS})
  add_library(${name} SHARED whisperjni.c)
  add_dependencies(${name} wh_${name})
  target_include_directories(${name} PRIVATE ${WSRC}/include ${WSRC}/ggml/include)
  target_compile_options(${name} PRIVATE -O3)
  target_link_libraries(${name} -Wl,--start-group ${LIBS} -Wl,--end-group log android m dl)
  target_link_options(${name} PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL)
  set_target_properties(${name} PROPERTIES LINKER_LANGUAGE CXX)
  set(WH_LAST wh_${name} PARENT_SCOPE)
endfunction()

if(ANDROID_ABI STREQUAL "arm64-v8a")
  whisper_variant(whisperjni_v82 "-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16")
  whisper_variant(whisperjni "-DGGML_CPU_ARM_ARCH=armv8-a")
else()
  whisper_variant(whisperjni "")
endif()
