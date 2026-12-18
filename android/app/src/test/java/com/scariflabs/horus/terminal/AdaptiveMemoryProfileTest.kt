package com.scariflabs.horus.terminal

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AdaptiveMemoryProfileTest {

  @Test
  fun `auto tier classifies 2GB, 4GB, and 8GB devices accurately`() {
    val twoGb = AdaptiveMemoryProfile(2L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.AUTO)
    val fourGb = AdaptiveMemoryProfile(4L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.AUTO)
    val eightGb = AdaptiveMemoryProfile(8L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.AUTO)

    assertEquals(MemoryTier.ULTRA_LOW, twoGb.tier)
    assertEquals(1, twoGb.defaultMaxConcurrentSessions())
    assertEquals(4L * AdaptiveMemoryProfile.ONE_MIB, twoGb.scrollbackMaxBytes())
    assertTrue(twoGb.defaultAutoHibernateIdle())

    assertEquals(MemoryTier.MID_LOW, fourGb.tier)
    assertEquals(2, fourGb.defaultMaxConcurrentSessions())
    assertEquals(6L * AdaptiveMemoryProfile.ONE_MIB, fourGb.scrollbackMaxBytes())
    assertTrue(fourGb.defaultAutoHibernateIdle())

    assertEquals(MemoryTier.HIGH, eightGb.tier)
    assertEquals(2, eightGb.defaultMaxConcurrentSessions())
    assertEquals(10L * AdaptiveMemoryProfile.ONE_MIB, eightGb.scrollbackMaxBytes())
    assertFalse(eightGb.defaultAutoHibernateIdle())
  }

  @Test
  fun `explicit on and off modes override auto tier`() {
    val forcedOnEightGb = AdaptiveMemoryProfile(8L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.ON)
    assertEquals(MemoryTier.MID_LOW, forcedOnEightGb.tier)
    assertTrue(forcedOnEightGb.isLowMemoryActive)

    val forcedOffTwoGb = AdaptiveMemoryProfile(2L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.OFF)
    assertEquals(MemoryTier.HIGH, forcedOffTwoGb.tier)
    assertFalse(forcedOffTwoGb.isLowMemoryActive)
  }

  @Test
  fun `ultra low tier injects full Bun, mimalloc, glibc, and agent memory caps`() {
    val profile = AdaptiveMemoryProfile(2L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.AUTO)

    val claudeEnv = profile.guestEnvironment(TerminalRuntimeContract.TOOLCHAIN_TARGET_CLAUDE)
    assertTrue(claudeEnv.contains("BUN_OPTIONS=--smol"))
    assertTrue(claudeEnv.contains("BUN_JSC_forceRAMSize=${AdaptiveMemoryProfile.JSC_RAM_256_MIB}"))
    assertTrue(claudeEnv.contains("MIMALLOC_PURGE_DELAY=0"))
    assertTrue(claudeEnv.contains("MIMALLOC_PURGE_DECOMMITS=1"))
    assertTrue(claudeEnv.contains("MALLOC_ARENA_MAX=2"))
    assertTrue(claudeEnv.contains("NODE_OPTIONS=--max-old-space-size=256"))
    assertTrue(claudeEnv.contains("DISABLE_AUTOUPDATER=1"))
    assertTrue(claudeEnv.contains("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1"))
    assertTrue(claudeEnv.contains("CLAUDE_CODE_DISABLE_1M_CONTEXT=1"))
    assertFalse(claudeEnv.any { it.startsWith("OPENCODE_") })

    val opencodeEnv = profile.guestEnvironment(TerminalRuntimeContract.TOOLCHAIN_TARGET_OPENCODE)
    assertTrue(opencodeEnv.contains("OPENCODE_DISABLE_AUTOUPDATE=true"))
    assertTrue(opencodeEnv.contains("OPENCODE_DISABLE_LSP_DOWNLOAD=true"))
    assertTrue(opencodeEnv.contains("OPENCODE_DISABLE_DEFAULT_PLUGINS=true"))
    assertFalse(opencodeEnv.any { it.startsWith("CLAUDE_CODE_") })
  }

  @Test
  fun `high tier applies gentle allocator hygiene without restricting agents`() {
    val profile = AdaptiveMemoryProfile(12L * AdaptiveMemoryProfile.ONE_GIB, LowMemoryMode.AUTO)
    val env = profile.guestEnvironment(TerminalRuntimeContract.TOOLCHAIN_TARGET_CLAUDE)
    assertTrue(env.contains("MIMALLOC_PURGE_DECOMMITS=1"))
    assertTrue(env.contains("MIMALLOC_PURGE_DELAY=10"))
    assertTrue(env.contains("MALLOC_ARENA_MAX=2"))
    assertFalse(env.contains("BUN_OPTIONS=--smol"))
    assertFalse(env.contains("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1"))
  }
}
