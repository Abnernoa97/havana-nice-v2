// Existing retention limits in one place. This module owns no disk, network,
// credential, upload, eviction, or cache lifecycle. Platform budgets differ intentionally.
export const CACHE_MIB=1024*1024;
export const CACHE_DAY_MS=24*60*60*1000;
export const NATIVE_CACHE_FREE_RESERVE=256*CACHE_MIB;
export const MEMBER_JPEG_MAX_BYTES=1_500_000;
export const MEMBER_IMAGE_MAX_AGE_MS=2*CACHE_DAY_MS;
export const RETAINED_AUDIO_MAX_BYTES=30*CACHE_MIB;
export const RETAINED_AUDIO_MAX_AGE_MS=7*CACHE_DAY_MS;
export const NATIVE_CACHE_POLICY={
 chatPhoto:{originalMax:100*CACHE_MIB,budget:512*CACHE_MIB,partialTtl:CACHE_DAY_MS},
 memberJpeg:{budget:64*CACHE_MIB,items:80,max:MEMBER_JPEG_MAX_BYTES,age:MEMBER_IMAGE_MAX_AGE_MS},
 story:{budget:32*CACHE_MIB,items:24,max:MEMBER_JPEG_MAX_BYTES},
 audio:{budget:256*CACHE_MIB,items:40,max:RETAINED_AUDIO_MAX_BYTES,age:RETAINED_AUDIO_MAX_AGE_MS},
} as const;
export const PWA_PRIVATE_IMAGE_POLICY={items:360,bytes:96*CACHE_MIB,max:MEMBER_JPEG_MAX_BYTES,hot:28,age:MEMBER_IMAGE_MAX_AGE_MS} as const;
export const PWA_RETAINED_MEDIA_POLICY={
 audio:{bytes:128*CACHE_MIB,items:24,max:RETAINED_AUDIO_MAX_BYTES,age:RETAINED_AUDIO_MAX_AGE_MS},
 book:{bytes:96*CACHE_MIB,items:40,max:5*CACHE_MIB,age:MEMBER_IMAGE_MAX_AGE_MS},
 video:{bytes:96*CACHE_MIB,items:8,max:16*CACHE_MIB,age:MEMBER_IMAGE_MAX_AGE_MS},
} as const;
