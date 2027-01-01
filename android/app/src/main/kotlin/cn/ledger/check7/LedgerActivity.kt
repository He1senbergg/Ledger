package cn.ledger.check7

import android.app.Activity
import android.os.Bundle

/** Visible Ledger screens share the home lock. The windowless punch shortcut stays independent. */
abstract class LedgerActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AppRotation.restore(this)
    }

    override fun onResume() {
        super.onResume()
        AppRotation.restore(this)
    }
}
