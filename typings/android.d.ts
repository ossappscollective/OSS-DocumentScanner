declare namespace com {
    export namespace akylas {
        export namespace cardwallet {
            export namespace wallet {
                export class WalletRole {
                    static isAvailable(context: android.content.Context): boolean;
                    static isHeld(context: android.content.Context): boolean;
                    static createRequestIntent(context: android.content.Context): android.content.Intent;
                    static setServiceEnabled(context: android.content.Context, enabled: boolean): void;
                }
            }
        }
    }
    export namespace tns {
        export class NativeScriptException {
            static getStackTraceAsString(ex): String;
        }
    }
}
