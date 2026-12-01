#!/bin/bash
# Cross-platform build script for Novi
# Usage: ./buildit.sh <target>
#   ./buildit.sh deb        - build Debian package (Linux)
#   ./buildit.sh win        - build Windows NSIS installer
#   ./buildit.sh installer  - build Windows NSIS installer (same as win)
#   ./buildit.sh portable   - build Windows portable EXE

set -e

print_usage() {
    echo "Usage: ./buildit.sh <target>"
    echo ""
    echo "Targets:"
    echo "  deb       - Build Debian package (Linux)"
    echo "  win       - Build Windows NSIS installer"
    echo "  installer - Build Windows NSIS installer (same as win)"
    echo "  portable  - Build Windows portable EXE"
}

if [ -z "$1" ] || [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
    print_usage
    exit 0
fi

TARGET="$1"

echo "Cleaning previous builds..."
npm run clean

echo "Building TypeScript..."
npm run build

# Generate pack icons into scripts/packaging for electron-builder
npm run copy:icon

export CSC_IDENTITY_AUTO_DISCOVERY=false

pack_win_nsis() {
    echo "Building Windows NSIS installer..."
    export ELECTRON_BUILDER_NSIS_SKIP_SIGNING=true
    npx electron-builder --win nsis --publish never
}

case "$TARGET" in
    deb)
        echo "Building Debian package (gzip — fpm prints nothing until it finishes)..."
        npx electron-builder --linux deb --publish never
        ;;
    win|installer)
        pack_win_nsis
        ;;
    portable)
        echo "Building Windows portable..."
        export ELECTRON_BUILDER_NSIS_SKIP_SIGNING=true
        npx electron-builder --win portable --publish never
        ;;
    *)
        echo "Unknown target: $TARGET"
        echo ""
        print_usage
        exit 1
        ;;
esac

echo "Packaging complete! Check release/ for output."
