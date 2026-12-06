#!/bin/sh
# Create the "penrook" test bucket on the SeaweedFS S3 service (retries while it starts).
tries=0
while [ "$tries" -lt 30 ]; do
    if curl -fsS --aws-sigv4 "aws:amz:us-east-1:s3" --user "penrook:penrook-secret" http://s3:8333/penrook > /dev/null 2>&1; then
        echo "bucket penrook exists"
        exit 0
    fi
    if curl -fsS --aws-sigv4 "aws:amz:us-east-1:s3" --user "penrook:penrook-secret" -X PUT http://s3:8333/penrook > /dev/null 2>&1; then
        echo "bucket penrook created"
        exit 0
    fi
    tries=$((tries + 1))
    sleep 2
done
echo "could not create the bucket" >&2
exit 1
