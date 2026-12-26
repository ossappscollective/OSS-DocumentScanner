package com.akylas.cardwallet.wallet

import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

/** the system wallet role, for the settings of the app (RoleManager is not in the JS metadata) */
class WalletRole {
    companion object {
        @JvmStatic
        fun isAvailable(context: Context): Boolean {
            // before Android 15 the wallet is the NFC payment app, which this app is not
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                return false
            }
            return context.getSystemService(RoleManager::class.java)?.isRoleAvailable(RoleManager.ROLE_WALLET) == true
        }

        @JvmStatic
        fun isHeld(context: Context): Boolean {
            if (!isAvailable(context)) {
                return false
            }
            return context.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_WALLET) == true
        }

        @JvmStatic
        fun createRequestIntent(context: Context): Intent? {
            if (!isAvailable(context)) {
                return null
            }
            return context.getSystemService(RoleManager::class.java)?.createRequestRoleIntent(RoleManager.ROLE_WALLET)
        }

        @JvmStatic
        fun setServiceEnabled(context: Context, enabled: Boolean) {
            val state = if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            context.packageManager.setComponentEnabledSetting(
                ComponentName(context, CardWalletQuickAccessService::class.java),
                state,
                PackageManager.DONT_KILL_APP
            )
        }
    }
}
