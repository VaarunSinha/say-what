#!/usr/bin/env bash
# Deploys the game to AWS with the AWS CLI. Safe to run again: it updates what exists.
#   page: S3 behind CloudFront    /api/*: Lambda function URL    limits and cache: DynamoDB
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_REGION="${AWS_REGION:-us-east-1}" AWS_DEFAULT_REGION="${AWS_REGION:-us-east-1}" AWS_PAGER=""

NAME=say-what
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
BUCKET="$NAME-$(printf '%s' "$ACCOUNT" | shasum -a 256 | cut -c1-10)"
PARAMETER="/$NAME/typesafe-api-key"
BUILD=$(mktemp -d)
trap 'rm -rf "$BUILD"' EXIT
say() { printf '\n== %s\n' "$*"; }

say "DynamoDB table"
if ! aws dynamodb describe-table --table-name "$NAME" >/dev/null 2>&1; then
  aws dynamodb create-table --table-name "$NAME" --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=pk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH >/dev/null
  aws dynamodb wait table-exists --table-name "$NAME"
  aws dynamodb update-time-to-live --table-name "$NAME" \
    --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null
fi

say "Role for the function"
if ! aws iam get-role --role-name "$NAME-lambda" >/dev/null 2>&1; then
  aws iam create-role --role-name "$NAME-lambda" --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  NEW_ROLE=1
fi
aws iam attach-role-policy --role-name "$NAME-lambda" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
aws iam put-role-policy --role-name "$NAME-lambda" --policy-name app --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[
  {\"Effect\":\"Allow\",\"Action\":[\"dynamodb:GetItem\",\"dynamodb:PutItem\",\"dynamodb:UpdateItem\"],\"Resource\":\"arn:aws:dynamodb:$AWS_REGION:$ACCOUNT:table/$NAME\"},
  {\"Effect\":\"Allow\",\"Action\":\"transcribe:TranscribeAudio\",\"Resource\":\"*\"},
  {\"Effect\":\"Allow\",\"Action\":\"ssm:GetParameter\",\"Resource\":\"arn:aws:ssm:$AWS_REGION:$ACCOUNT:parameter$PARAMETER\"}]}"
[ -z "${NEW_ROLE:-}" ] || sleep 12 # a new role takes a moment to reach Lambda

say "Server code"
node_modules/.bin/esbuild aws/lambda.js --bundle --platform=node --target=node22 --format=esm \
  --log-level=warning --outfile="$BUILD/index.mjs"
(cd "$BUILD" && zip -q function.zip index.mjs)

if aws lambda get-function --function-name "$NAME" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$NAME" --zip-file "fileb://$BUILD/function.zip" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$NAME"
  SECRET=$(aws lambda get-function-configuration --function-name "$NAME" --query Environment.Variables.ORIGIN_SECRET --output text)
  PUBLIC_HOST=$(aws lambda get-function-configuration --function-name "$NAME" --query Environment.Variables.PUBLIC_HOST --output text)
else
  SECRET=$(openssl rand -hex 24)
  PUBLIC_HOST=pending
fi
environment() {
  printf '{"Variables":{"STT_PROVIDER":"transcribe","TABLE":"%s","JEV_PARAMETER":"%s","ORIGIN_SECRET":"%s","PUBLIC_HOST":"%s","DAILY_BUDGET_USD":"0.50","VISITOR_PER_MINUTE":"30","VISITOR_PER_DAY":"250"}}' \
    "$NAME" "$PARAMETER" "$SECRET" "$PUBLIC_HOST"
}
if ! aws lambda get-function --function-name "$NAME" >/dev/null 2>&1; then
  aws lambda create-function --function-name "$NAME" --runtime nodejs22.x --architectures arm64 \
    --handler index.handler --memory-size 512 --timeout 25 --environment "$(environment)" \
    --role "arn:aws:iam::$ACCOUNT:role/$NAME-lambda" --zip-file "fileb://$BUILD/function.zip" >/dev/null
  aws lambda wait function-active-v2 --function-name "$NAME"
  aws logs create-log-group --log-group-name "/aws/lambda/$NAME" 2>/dev/null || true
  aws logs put-retention-policy --log-group-name "/aws/lambda/$NAME" --retention-in-days 14
fi

if ! aws lambda get-function-url-config --function-name "$NAME" >/dev/null 2>&1; then
  aws lambda create-function-url-config --function-name "$NAME" --auth-type NONE >/dev/null
fi
# A public URL needs two permissions; the secret header above is what actually guards it.
aws lambda add-permission --function-name "$NAME" --statement-id url --principal '*' \
  --action lambda:InvokeFunctionUrl --function-url-auth-type NONE >/dev/null 2>&1 || true
# Older CLIs have no flag for "only through the URL", so this one request is signed here.
(eval "$(aws configure export-credentials --format env)" && node --input-type=module -e '
  import { awsCall } from "./src/aws-sign.js";
  await awsCall(process.env, {
    service: "lambda", target: "AddPermission", path: `/2015-03-31/functions/${process.argv[1]}/policy`,
    payload: { StatementId: "url-invoke", Action: "lambda:InvokeFunction", Principal: "*", InvokedViaFunctionUrl: true },
  }).catch((e) => { if (e.awsName !== "ResourceConflictException" && !e.message.includes("409")) throw e; });
' "$NAME")
API_HOST=$(aws lambda get-function-url-config --function-name "$NAME" --query FunctionUrl --output text | sed -E 's#https://([^/]+)/?#\1#')

say "Bucket for the page"
aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null || aws s3 mb "s3://$BUCKET" >/dev/null

say "CloudFront"
OAC=$(aws cloudfront list-origin-access-controls --query "OriginAccessControlList.Items[?Name=='$NAME'].Id | [0]" --output text)
if [ "$OAC" = None ]; then
  OAC=$(aws cloudfront create-origin-access-control --query OriginAccessControl.Id --output text \
    --origin-access-control-config "Name=$NAME,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3")
fi
DIST=$(aws cloudfront list-distributions --query "DistributionList.Items[?Comment=='$NAME'].Id | [0]" --output text)
if [ "$DIST" = None ]; then
  cat > "$BUILD/distribution.json" <<JSON
{
  "CallerReference": "$NAME-$(date +%s)", "Comment": "$NAME", "Enabled": true,
  "DefaultRootObject": "index.html", "PriceClass": "PriceClass_200", "HttpVersion": "http2and3",
  "Origins": { "Quantity": 2, "Items": [
    { "Id": "page", "DomainName": "$BUCKET.s3.$AWS_REGION.amazonaws.com", "OriginAccessControlId": "$OAC",
      "S3OriginConfig": { "OriginAccessIdentity": "" } },
    { "Id": "api", "DomainName": "$API_HOST",
      "CustomHeaders": { "Quantity": 1, "Items": [ { "HeaderName": "x-origin-secret", "HeaderValue": "$SECRET" } ] },
      "CustomOriginConfig": { "HTTPPort": 80, "HTTPSPort": 443, "OriginProtocolPolicy": "https-only",
        "OriginSslProtocols": { "Quantity": 1, "Items": ["TLSv1.2"] } } }
  ] },
  "DefaultCacheBehavior": { "TargetOriginId": "page", "ViewerProtocolPolicy": "redirect-to-https",
    "Compress": true, "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6",
    "ResponseHeadersPolicyId": "67f7725c-6f97-4210-82d7-5512b31e9d03" },
  "CacheBehaviors": { "Quantity": 1, "Items": [
    { "PathPattern": "/api/*", "TargetOriginId": "api", "ViewerProtocolPolicy": "https-only", "Compress": true,
      "CachePolicyId": "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
      "OriginRequestPolicyId": "b689b0a8-53d0-40ab-baf2-68738e2966ac",
      "AllowedMethods": { "Quantity": 7, "Items": ["GET","HEAD","OPTIONS","PUT","POST","PATCH","DELETE"],
        "CachedMethods": { "Quantity": 2, "Items": ["GET","HEAD"] } } }
  ] }
}
JSON
  DIST=$(aws cloudfront create-distribution --distribution-config "file://$BUILD/distribution.json" \
    --query Distribution.Id --output text)
fi

# Run once with CUSTOM_DOMAIN=your.domain to serve it too. It needs a certificate in us-east-1
# that has been issued, and a CNAME from the domain to the CloudFront address.
if [ -n "${CUSTOM_DOMAIN:-}" ]; then
  say "Custom domain"
  CERT=$(aws acm list-certificates --region us-east-1 --certificate-statuses ISSUED \
    --query "CertificateSummaryList[?DomainName=='$CUSTOM_DOMAIN'].CertificateArn | [0]" --output text)
  [ "$CERT" != None ] || { echo "No issued certificate for $CUSTOM_DOMAIN yet. Check its validation record."; exit 1; }
  aws cloudfront get-distribution-config --id "$DIST" >"$BUILD/current.json"
  python3 -I -c '
import json, sys
current, domain, cert = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
config = current["DistributionConfig"]
config["Aliases"] = {"Quantity": 1, "Items": [domain]}
config["ViewerCertificate"] = {"ACMCertificateArn": cert, "SSLSupportMethod": "sni-only", "MinimumProtocolVersion": "TLSv1.2_2021"}
json.dump(config, open(sys.argv[4], "w"))
' "$BUILD/current.json" "$CUSTOM_DOMAIN" "$CERT" "$BUILD/updated.json"
  aws cloudfront update-distribution --id "$DIST" --distribution-config "file://$BUILD/updated.json" \
    --if-match "$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["ETag"])' "$BUILD/current.json")" >/dev/null
fi
PUBLIC_HOST=$(aws cloudfront get-distribution --id "$DIST" --output text --query \
  "join(',', [Distribution.DomainName, join(',', Distribution.DistributionConfig.Aliases.Items || \`[]\`)])")
PUBLIC_HOST=${PUBLIC_HOST%,}
SITE=${PUBLIC_HOST##*,}
aws s3api put-bucket-policy --bucket "$BUCKET" --policy "{\"Version\":\"2012-10-17\",\"Statement\":[
  {\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"cloudfront.amazonaws.com\"},\"Action\":\"s3:GetObject\",\"Resource\":\"arn:aws:s3:::$BUCKET/*\",
   \"Condition\":{\"StringEquals\":{\"AWS:SourceArn\":\"arn:aws:cloudfront::$ACCOUNT:distribution/$DIST\"}}}]}"
aws lambda update-function-configuration --function-name "$NAME" --environment "$(environment)" >/dev/null
aws lambda wait function-updated-v2 --function-name "$NAME"

say "Upload the page"
# Art rarely changes; the page and code are revalidated so an update shows at once.
aws s3 sync public/art "s3://$BUCKET/art" --delete --cache-control "public,max-age=86400" --only-show-errors
aws s3 sync public "s3://$BUCKET" --delete --exclude "art/*" --exclude "_headers" --exclude ".DS_Store" --exclude "*/.DS_Store" \
  --cache-control "no-cache" --only-show-errors
aws cloudfront create-invalidation --distribution-id "$DIST" --paths '/*' >/dev/null
aws cloudfront wait distribution-deployed --id "$DIST"

say "Live at https://$SITE"
