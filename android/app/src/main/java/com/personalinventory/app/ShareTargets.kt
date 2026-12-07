package com.personalinventory.app

/** v1.1: where "Share" sends things. Pure Kotlin (unit-tested). */
object ShareTargets {
    const val WHATSAPP = "whatsapp"
    const val ANY = "any"

    /** WhatsApp, then WhatsApp Business; if neither is installed the system share sheet is used. */
    val WHATSAPP_PACKAGES = listOf("com.whatsapp", "com.whatsapp.w4b")

    fun clean(target: String?): String = if (target == WHATSAPP) WHATSAPP else ANY

    fun packagesFor(target: String?): List<String> = if (clean(target) == WHATSAPP) WHATSAPP_PACKAGES else emptyList()
}
