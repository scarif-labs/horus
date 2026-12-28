package com.scariflabs.horus.terminal

/** Pinned ARM64 versions for Alpine and Debian. */
internal object HarnessInstall {
  const val CLAUDE_VERSION = "2.1.352"
  const val CODEX_VERSION = "0.179.0"
  const val OPENCODE_VERSION = "1.19.6"
  val VERSION_PATTERN = Regex("""[0-9]{1,8}(\.[0-9]{1,8}){2}(-[A-Za-z0-9][A-Za-z0-9.-]{0,39})?""")
  private const val DOWNLOAD_TIMEOUT_SECONDS = 600

  // From the pinned Claude release's manifest, shared by the app and SSH installers.
  private const val CLAUDE_GLIBC_SHA256 = "c8cb45c2b0d99c8ff8c8d5c82bee3164a367da500de74635afb656278edf8588"
  private const val CLAUDE_MUSL_SHA256 = "25faf184d030daada8f53e358b7d54f6b1f57a2e0937d8d7f1423c9213caede4"
  private const val CLAUDE_GLIBC_DOWNLOAD_KB = 335098
  private const val CLAUDE_MUSL_DOWNLOAD_KB = 326686

  private val CODEX_PAYLOAD = """
      codex_native_path() {
        codex_root=${'$'}{codex_entry%/bin/codex.js}
        codex_platform=${'$'}codex_root
        for candidate in "${'$'}codex_root/node_modules/@openai/codex-linux-arm64" "${'$'}{codex_root%/codex}/codex-linux-arm64"; do
          if [ -f "${'$'}candidate/package.json" ]; then codex_platform=${'$'}candidate; break; fi
        done
        for candidate in "${'$'}codex_platform/vendor/aarch64-unknown-linux-musl/bin/codex" "${'$'}codex_platform/vendor/aarch64-unknown-linux-musl/codex/codex"; do
          if [ -x "${'$'}candidate" ]; then codex_native=${'$'}candidate; return 0; fi
        done
        return 1
      }
      codex_metadata_valid() {
        codex_native_path || return 1
        /usr/bin/node --input-type=commonjs -e '
          const fs = require("fs");
          const [root, platform] = process.argv.slice(1);
          const wrapper = JSON.parse(fs.readFileSync(root + "/package.json"));
          const native = JSON.parse(fs.readFileSync(platform + "/package.json"));
          const spec = wrapper.optionalDependencies?.["@openai/codex-linux-arm64"];
          if (platform !== root) {
            if (!spec?.startsWith("npm:@openai/codex@") || native.version !== spec.slice("npm:@openai/codex@".length) || native.version !== wrapper.version + "-linux-arm64") process.exit(1);
          } else if (spec || !wrapper.version) process.exit(1);
          console.log(wrapper.version);
        ' "${'$'}codex_root" "${'$'}codex_platform"
      }
  """.trimIndent()

  val SCRIPT = """
      export npm_config_maxsockets="${'$'}{npm_config_maxsockets:-4}"
      export UV_THREADPOOL_SIZE="${'$'}{UV_THREADPOOL_SIZE:-2}"
      agent_name_and_version() {
        agent_tool=${'$'}1
        case "${'$'}agent_tool" in
          claude) agent_name='Claude Code'; agent_pin=$CLAUDE_VERSION; agent_failure_code=22 ;;
          codex) agent_name=Codex; agent_pin=$CODEX_VERSION; agent_failure_code=23 ;;
          opencode) agent_name=OpenCode; agent_pin=$OPENCODE_VERSION; agent_failure_code=24 ;;
        esac
        agent_bin="${'$'}HOME/.local/bin"
        agent_launcher="${'$'}agent_bin/${'$'}agent_tool"
        agent_cache="${'$'}HOME/.cache/horus"
        agent_store="${'$'}HOME/.local/share/horus-agents/${'$'}agent_tool"
      }
      agent_download_kb() {
        # Rounded up from the pinned manifest.
        if [ "${'$'}agent_tool" = claude ]; then
          if [ -e /lib/ld-musl-aarch64.so.1 ]; then
            printf '%s\n' $CLAUDE_MUSL_DOWNLOAD_KB
          else
            printf '%s\n' $CLAUDE_GLIBC_DOWNLOAD_KB
          fi
        else
          printf '%s\n' 0
        fi
      }
      newer_than_pin() {
        valid_agent_version "${'$'}1" &&
          [ "${'$'}1" != "${'$'}agent_pin" ] &&
          [ "${'$'}(printf '%s\n' "${'$'}agent_pin" "${'$'}1" | sort -V | tail -n 1)" != "${'$'}agent_pin" ]
      }
      valid_agent_version() {
        case "${'$'}1" in *[!a-zA-Z0-9.-]*) return 1 ;; esac
        printf '%s\n' "${'$'}1" | grep -Eq '^[0-9]{1,8}(\.[0-9]{1,8}){2}(-[A-Za-z0-9][A-Za-z0-9.-]{0,39})?$'
      }
      agent_elf() {
        [ -f "${'$'}1" ] && [ -x "${'$'}1" ] || return 1
        case "${'$'}(od -An -tx1 -N20 "${'$'}1" | tr -d ' \n')" in
          7f454c460201????????????????????????b700) return 0 ;;
          *) return 1 ;;
        esac
      }
      agent_stamp() { stat -L -c '%s:%Y:%i:%d' "${'$'}1"; }
      read_agent_launcher() {
        [ -f "${'$'}1" ] && [ ! -L "${'$'}1" ] && [ -x "${'$'}1" ] || return 1
        launcher_text=${'$'}(head -c 1024 "${'$'}1") || return 1
        record=${'$'}(printf '%s\n' "${'$'}launcher_text" | sed -n '2p')
        prefix=${'$'}{record%% *}
        [ "${'$'}prefix" = '#' ] || return 1
        # Split the controlled metadata record without pathname expansion.
        set -f
        set -- ${'$'}record
        set +f
        [ "${'$'}#" -eq 5 ] && [ "${'$'}2" = horus-agent-v1 ] && valid_agent_version "${'$'}3" || return 1
        agent_version=${'$'}3
        agent_relative=${'$'}4
        agent_identity=${'$'}5
        case "${'$'}agent_relative" in
          *[!a-zA-Z0-9/@._-]*|*'/../'*|*'/./'*|*/..|*/.|*//* ) return 1 ;;
          .local/share/horus-agents/"${'$'}agent_tool"/release.*|.local/share/claude/versions/*|.local/lib/node_modules/*) ;;
          *) return 1 ;;
        esac
        agent_payload="${'$'}HOME/${'$'}agent_relative"
      }
      validated_agent_version() (
        read_agent_launcher "${'$'}1" &&
          [ "${'$'}(printf '%s\n' "${'$'}launcher_text" | head -n 1)" = '#!/bin/sh' ] &&
          [ "${'$'}(printf '%s\n' "${'$'}launcher_text" | tail -n 1)" = "exec \"\${'$'}HOME/${'$'}agent_relative\" \"\${'$'}@\"" ] &&
          agent_elf "${'$'}agent_payload" &&
          [ "${'$'}(agent_stamp "${'$'}agent_payload")" = "${'$'}agent_identity" ] || return 1
        printf '%s\n' "${'$'}agent_version"
      )
      write_agent_launcher() (
        new_launcher=${'$'}1
        new_payload=${'$'}2
        new_relative=${'$'}{new_payload#"${'$'}HOME/"}
        new_stamp=${'$'}(agent_stamp "${'$'}new_payload") || exit ${'$'}?
        {
          printf '#!/bin/sh\n# horus-agent-v1 %s %s %s\n' "${'$'}3" "${'$'}new_relative" "${'$'}new_stamp"
          case "${'$'}agent_tool" in
            claude) printf '%s\n' 'export DISABLE_AUTOUPDATER=1' ;;
            codex)
              case "${'$'}new_relative" in
                */node_modules/@openai/codex/node_modules/*)
                  codex_package_root=${'$'}{new_relative%/node_modules/@openai/codex-linux-arm64/*} ;;
                */node_modules/@openai/codex-linux-arm64/*)
                  codex_package_root="${'$'}{new_relative%/codex-linux-arm64/*}/codex" ;;
                *) codex_package_root=${'$'}{new_relative%/vendor/*} ;;
              esac
              printf '%s\n' 'export CODEX_MANAGED_BY_NPM=1'
              printf 'export CODEX_MANAGED_PACKAGE_ROOT="${'$'}HOME/%s"\n' "${'$'}codex_package_root"
              ;;
            opencode) printf '%s\n' 'export OPENCODE_DISABLE_AUTOUPDATE=true' ;;
          esac
          printf 'exec "${'$'}HOME/%s" "${'$'}@"\n' "${'$'}new_relative"
        } > "${'$'}new_launcher" && chmod 755 "${'$'}new_launcher"
      )
      agent_probe() {
        agent_elf "${'$'}1" || return 1
        probe_output=${'$'}(timeout -s KILL 20 "${'$'}1" --version) || return ${'$'}?
        case "${'$'}agent_tool" in
          codex) probe_version=${'$'}{probe_output#codex-cli } ;;
          claude) probe_version=${'$'}{probe_output% (Claude Code)} ;;
          opencode) probe_version=${'$'}probe_output ;;
        esac
        valid_agent_version "${'$'}probe_version" || return 1
        [ -z "${'$'}2" ] || [ "${'$'}probe_version" = "${'$'}2" ]
      }
      npm_package_version() {
        /usr/bin/node --input-type=commonjs -e '
          const fs = require("fs"), file = process.argv[1];
          if (fs.statSync(file).size > 65536) process.exit(1);
          process.stdout.write(JSON.parse(fs.readFileSync(file, "utf8")).version);
        ' "${'$'}1" 2>/dev/null
      }
${CODEX_PAYLOAD.prependIndent("      ")}
      legacy_agent_payload() {
        case "${'$'}agent_tool" in
          claude)
            if [ -L "${'$'}agent_launcher" ]; then
              agent_payload=${'$'}(readlink "${'$'}agent_launcher") || return 1
            else
              agent_payload=${'$'}(head -c 1024 "${'$'}agent_launcher" 2>/dev/null | sed -n 's/^exec "\${'$'}HOME\/\(\.local\/share\/claude\/versions\/[^"]*\)".*/\1/p')
            fi
            case "${'$'}agent_payload" in
              "${'$'}HOME/"*) ;;
              /root/.local/share/claude/versions/*)
                agent_payload="${'$'}HOME/${'$'}{agent_payload#/root/}" ;;
              .local/share/claude/versions/*) agent_payload="${'$'}HOME/${'$'}agent_payload" ;;
              ../share/claude/versions/*) agent_payload="${'$'}HOME/.local/${'$'}{agent_payload#../}" ;;
              *) return 1 ;;
            esac
            directory=${'$'}{agent_payload#"${'$'}HOME/.local/share/claude/versions/"}
            case "${'$'}directory" in */claude) directory=${'$'}{directory%/claude} ;; esac
            agent_version=${'$'}directory
            valid_agent_version "${'$'}agent_version"
            ;;
          codex)
            codex_parent="${'$'}HOME/.local/lib/node_modules/@openai"
            # An older installer can leave its original package at this path.
            if [ ! -e "${'$'}codex_parent/codex" ] && [ -d "${'$'}codex_parent/.codex.previous" ]; then
              mv "${'$'}codex_parent/.codex.previous" "${'$'}codex_parent/codex" || return 1
            fi
            codex_entry="${'$'}codex_parent/codex/bin/codex.js"
            agent_version=${'$'}(npm_package_version "${'$'}codex_parent/codex/package.json") || return 1
            [ -n "${'$'}(codex_metadata_valid)" ] && codex_native_path || return 1
            agent_payload=${'$'}codex_native
            ;;
          opencode)
            opencode_package="${'$'}HOME/.local/lib/node_modules/opencode-ai"
            agent_version=${'$'}(npm_package_version "${'$'}opencode_package/package.json") || return 1
            agent_payload="${'$'}opencode_package/bin/opencode"
            [ -f "${'$'}agent_payload" ] || agent_payload="${'$'}agent_payload.exe"
            ;;
        esac
      }
      download_claude() {
        # Share one deadline across both attempts. Let curl report timeout 28
        # and detect stalled transfers sooner.
        curl_deadline=${'$'}((${'$'}(date +%s) + $DOWNLOAD_TIMEOUT_SECONDS))
        curl_status=28
        for curl_attempt in 1 2; do
          curl_remaining=${'$'}((curl_deadline - ${'$'}(date +%s)))
          [ "${'$'}curl_remaining" -gt 0 ] || return "${'$'}curl_status"
          curl_status=0
          curl --connect-timeout 15 --max-time "${'$'}curl_remaining" --speed-limit 1024 --speed-time 30 \
            -fsSL --write-out '%{response_code}' "${'$'}1" -o "${'$'}2" > "${'$'}stage/claude-http" || curl_status=${'$'}?
          [ "${'$'}curl_status" -ne 0 ] || return 0
          [ "${'$'}curl_attempt" -eq 1 ] || return "${'$'}curl_status"
          curl_http=${'$'}(cat "${'$'}stage/claude-http")
          case "${'$'}curl_status:${'$'}curl_http" in
            5:*|6:*|7:*|18:*|28:*|52:*|55:*|56:*|22:408|22:429|22:500|22:502|22:503|22:504) ;;
            *) return "${'$'}curl_status" ;;
          esac
          printf '%s\n' 'Retrying Claude Code download once after a transient network error.'
          sleep 1
        done
      }
      stage_agent_install() {
        case "${'$'}agent_tool" in
          claude)
            claude_platform=linux-arm64
            claude_checksum=$CLAUDE_GLIBC_SHA256
            if [ -e /lib/ld-musl-aarch64.so.1 ]; then
              claude_platform=linux-arm64-musl
              claude_checksum=$CLAUDE_MUSL_SHA256
            fi
            agent_candidate="${'$'}stage/claude"
            # An existing download can satisfy this exact platform pin. Verify
            # the staged copy and let the caller probe its native version.
            if [ -n "${'$'}agent_payload" ] && agent_elf "${'$'}agent_payload"; then
              cp -p "${'$'}agent_payload" "${'$'}agent_candidate" || return ${'$'}?
              if printf '%s  %s\n' "${'$'}claude_checksum" "${'$'}agent_candidate" | sha256sum -c - >/dev/null 2>&1; then
                return 0
              fi
              rm -f "${'$'}agent_candidate" || return ${'$'}?
            fi
            download_claude \
              "https://downloads.claude.ai/claude-code-releases/$CLAUDE_VERSION/${'$'}claude_platform/claude" \
              "${'$'}agent_candidate" || return ${'$'}?
            rm -f "${'$'}stage/claude-http" || return ${'$'}?
            if ! printf '%s  %s\n' "${'$'}claude_checksum" "${'$'}agent_candidate" | sha256sum -c -; then
              if head -c 256 "${'$'}agent_candidate" | grep -qiE '<!doctype html|<html'; then
                printf '%s\n' 'Claude Code download returned a web page instead of the installer.' >&2
              else
                printf '%s\n' 'Claude Code download failed its checksum.' >&2
              fi
              return 1
            fi
            chmod 755 "${'$'}agent_candidate"
            ;;
          codex)
            # npm can skip an optional payload and still return success.
            agent_npm @openai/codex@$CODEX_VERSION \
              @openai/codex-linux-arm64@npm:@openai/codex@$CODEX_VERSION-linux-arm64 || return ${'$'}?
            codex_entry="${'$'}stage/lib/node_modules/@openai/codex/bin/codex.js"
            codex_native_path || return 1
            [ "${'$'}(codex_metadata_valid)" = "$CODEX_VERSION" ] || return 1
            agent_candidate=${'$'}codex_native
            ;;
          opencode)
            # Select the same platform package as the upstream postinstall.
            opencode_platform=opencode-linux-arm64
            if [ -e /lib/ld-musl-aarch64.so.1 ]; then opencode_platform="${'$'}opencode_platform-musl"; fi
            agent_npm "${'$'}opencode_platform@$OPENCODE_VERSION" || return ${'$'}?
            opencode_package="${'$'}stage/lib/node_modules/${'$'}opencode_platform"
            [ "${'$'}(npm_package_version "${'$'}opencode_package/package.json")" = "$OPENCODE_VERSION" ] || return 1
            agent_candidate="${'$'}opencode_package/bin/opencode"
            ;;
        esac
      }
      agent_npm_attempt() {
        # Never add --prefer-offline: it trusts a cached package index of any
        # age, so a pin published after that index fails with ETARGET forever.
        # npm still reuses cached tarballs, which it verifies by checksum.
        npm_status=0
        npm install --global --force --prefix "${'$'}stage" --omit=optional --ignore-scripts \
          --no-package-lock --no-audit --no-fund --no-progress --loglevel=error \
          --fetch-retries=0 --fetch-timeout=${DOWNLOAD_TIMEOUT_SECONDS * 1000} \
          "${'$'}@" >"${'$'}stage/npm.log" 2>&1 ||
          npm_status=${'$'}?
        cat "${'$'}stage/npm.log"
        return "${'$'}npm_status"
      }
      agent_npm() {
        if agent_npm_attempt "${'$'}@"; then
          rm -f "${'$'}stage/npm.log"
          return ${'$'}?
        else
          original_status=${'$'}?
        fi
        if ! grep -qiE '^npm (error|ERR!)[[:space:]]+code (EIDLETIMEOUT|ETIMEDOUT|ECONNRESET|EAI_AGAIN)[[:space:]]*$' "${'$'}stage/npm.log"; then
          return "${'$'}original_status"
        fi
        printf '%s\n' 'Retrying npm once after a transient network error.'
        rm -rf "${'$'}stage/bin" "${'$'}stage/lib" || return ${'$'}?
        sleep 1
        agent_npm_attempt "${'$'}@" && rm -f "${'$'}stage/npm.log"
      }
      ensure_agent() (
        agent_action=${'$'}1
        if [ "${'$'}agent_action" = reuse ] && validated_agent_version "${'$'}agent_launcher" >/dev/null; then exit 0; fi
        mkdir -p "${'$'}agent_bin" "${'$'}agent_cache" "${'$'}agent_store" || exit ${'$'}?
        exec 8>>"${'$'}agent_cache/${'$'}agent_tool-install.lock"
        flock 8 || exit ${'$'}?
        if [ "${'$'}agent_action" = reuse ] && validated_agent_version "${'$'}agent_launcher" >/dev/null; then exit 0; fi
        [ ! -d "${'$'}agent_launcher" ] || exit 1

        pending="${'$'}agent_bin/.${'$'}agent_tool.horus-pending"
        stage="${'$'}agent_store/.stage"
        rm -rf "${'$'}stage" || exit ${'$'}?
        rm -f "${'$'}pending" || exit ${'$'}?
        trap 'rm -rf "${'$'}stage"; rm -f "${'$'}pending"' EXIT
        trap 'exit 1' HUP INT TERM

        previous=
        if read_agent_launcher "${'$'}agent_launcher"; then
          case "${'$'}agent_payload" in
            "${'$'}agent_store"/release.*/payload/*) previous="${'$'}{agent_payload%%/payload/*}/previous" ;;
          esac
        else
          agent_version=
          agent_payload=
          if [ "${'$'}agent_action" != rollback ]; then
            if [ ! -L "${'$'}agent_launcher" ] && agent_elf "${'$'}agent_launcher"; then
              agent_payload=${'$'}agent_launcher
            else
              legacy_agent_payload || agent_payload=
            fi
          fi
        fi
        if [ "${'$'}agent_action" = rollback ]; then
          if [ -z "${'$'}previous" ] || ! validated_agent_version "${'$'}previous" >/dev/null; then
            printf 'No validated previous %s install is available.\n' "${'$'}agent_name" >&2
            exit 1
          fi
          cp -p "${'$'}previous" "${'$'}pending" && mv -f "${'$'}pending" "${'$'}agent_launcher"
          exit ${'$'}?
        fi
        existing_version=${'$'}agent_version
        probe_version=
        if [ -n "${'$'}agent_payload" ] && ! validated_agent_version "${'$'}agent_launcher" >/dev/null; then
          probe_status=0
          agent_probe "${'$'}agent_payload" "${'$'}existing_version" || probe_status=${'$'}?
          case "${'$'}probe_status" in
            0)
              existing_version=${'$'}probe_version
              # Copy a standalone executable before replacing its own path.
              # Other legacy payloads already live outside the launcher path.
              if [ "${'$'}agent_payload" = "${'$'}agent_launcher" ]; then
                release=${'$'}(mktemp -d "${'$'}agent_store/release.XXXXXX") || exit ${'$'}?
                mkdir "${'$'}release/payload" &&
                  cp -p "${'$'}agent_payload" "${'$'}release/payload/${'$'}agent_tool" || exit ${'$'}?
                agent_payload="${'$'}release/payload/${'$'}agent_tool"
              fi
              write_agent_launcher "${'$'}pending" "${'$'}agent_payload" "${'$'}existing_version" &&
                mv -f "${'$'}pending" "${'$'}agent_launcher" || exit ${'$'}?
              [ "${'$'}agent_action" != reuse ] || exit 0
              ;;
            124|137)
              printf '%s readiness probe was interrupted. The existing installation was preserved.\n' "${'$'}agent_name" >&2
              exit "${'$'}probe_status"
              ;;
          esac
        fi
        # A broken user-managed upgrade is never replaced by an older APK pin.
        if newer_than_pin "${'$'}probe_version"; then existing_version=${'$'}probe_version; fi
        if newer_than_pin "${'$'}existing_version"; then
          printf '%s %s was preserved. Horus can install %s. Use the agent’s supported repair or explicitly roll back.\n' \
            "${'$'}agent_name" "${'$'}existing_version" "${'$'}agent_pin" >&2
          exit 1
        fi

        if command -v prepare_agent_packages >/dev/null 2>&1; then prepare_agent_packages || exit ${'$'}?; fi
        printf 'Installing %s %s…\n' "${'$'}agent_name" "${'$'}agent_pin"
        mkdir "${'$'}stage" || exit ${'$'}?
        status=0
        stage_agent_install && agent_probe "${'$'}agent_candidate" "${'$'}agent_pin" || status=${'$'}?
        if [ "${'$'}status" -ne 0 ]; then
          printf '%s install or validation failed. Any previous installation was preserved.\n' "${'$'}agent_name" >&2
          exit "${'$'}status"
        fi
        # A normal reinstall of an identical validated pin needs no new release.
        if [ "${'$'}(validated_agent_version "${'$'}agent_launcher")" = "${'$'}agent_pin" ] &&
          read_agent_launcher "${'$'}agent_launcher" &&
          cmp -s "${'$'}agent_payload" "${'$'}agent_candidate"; then
          exit 0
        fi
        # Keep each release at its own path so running processes retain it.
        release=${'$'}(mktemp -d "${'$'}agent_store/release.XXXXXX") || exit ${'$'}?
        mv "${'$'}stage" "${'$'}release/payload" || exit ${'$'}?
        new_payload="${'$'}release/payload/${'$'}{agent_candidate#"${'$'}stage/"}"
        write_agent_launcher "${'$'}pending" "${'$'}new_payload" "${'$'}agent_pin" || exit ${'$'}?
        validated_agent_version "${'$'}pending" >/dev/null || exit ${'$'}?
        # Each release owns its rollback target. Interrupting publication
        # leaves the previous active launcher and its rollback target intact.
        if validated_agent_version "${'$'}agent_launcher" >/dev/null; then
          cp -p "${'$'}agent_launcher" "${'$'}release/previous" || exit ${'$'}?
        elif [ -n "${'$'}previous" ] && validated_agent_version "${'$'}previous" >/dev/null; then
          cp -p "${'$'}previous" "${'$'}release/previous" || exit ${'$'}?
        fi
        mv -f "${'$'}pending" "${'$'}agent_launcher"
      )
  """.trimIndent()
}
