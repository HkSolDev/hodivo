-- Give GOVERNMENT to every account the digest mails today; skip if already present.
UPDATE "AuthUser"
SET "accountTags" = array_append("accountTags", 'GOVERNMENT'::"AccountTag")
WHERE (
  'STUDENT'::"AccountTag" = ANY("accountTags")
  OR NOT ('ADVERTISER'::"AccountTag" = ANY("accountTags"))
)
AND NOT ('GOVERNMENT'::"AccountTag" = ANY("accountTags"));
