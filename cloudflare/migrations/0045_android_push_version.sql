-- Optional installed version; legacy Android clients continue registering unchanged.
ALTER TABLE member_push_devices ADD COLUMN android_version_code INTEGER
 CHECK(android_version_code IS NULL OR android_version_code BETWEEN 1 AND 2147483647);
