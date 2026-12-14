#!/bin/sh
# Installs the package as it is in this folder into the site of a course, to try
# there the changes made here (nothing is written to the course: package.json and
# package-lock.json stay as they are). From the root of this repository:
#
#   scripts/install.sh ../../IS/IS-Slides/site
set -e
cd "$(dirname "$0")/.."
dir=$(mktemp -d)
name=$(node -p "require('./package.json').name + '-' + require('./package.json').version")
npm pack --silent --pack-destination "$dir" >/dev/null
cd "$1"
npm install --no-save --no-audit --no-fund "$dir/$name.tgz"
rm -rf "$dir"
