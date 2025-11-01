// ===========================
//  Imports & Globals
// ===========================
import { cborHex, txEnd } from "./static.js";
import * as helios from "./helios.js";
import {
  init,
  walletEssentials,
  addressFunc,
  shortAddressFunc,
  txPrerequisites,
  hlib,
  getNetworkParams,
} from "./coxylib.js";
import { j } from "./jimba.js";

// import datumJson from "../assets/campaign-datum.json" assert { type: "json" };

// Replace with your real compiled CBOR hex
const CAMPAIGN_CBOR = cborHex;
console.log(
  Object.keys(helios).filter((k) => k.toLowerCase().includes("program"))
);
console.log(typeof helios.UplcProgram.fromCbor);
console.log("Helios version:", helios.VERSION);

const validator = helios.UplcProgram.fromCbor(CAMPAIGN_CBOR);
console.log(validator);

const scriptHash = validator.validatorHash;
console.log(scriptHash);
const scriptAddress = helios.Address.fromValidatorHash(validator.validatorHash);
console.log("✅ Script Address:", scriptAddress.toBech32());

let wallet = null;
let walletData = null;

// ===========================
//  Connect Wallet
// ===========================
const connectWalletBtn = document.getElementById("connectWalletBtn");
const walletAddressEl = document.getElementById("walletAddress");

connectWalletBtn.addEventListener("click", async () => {
  try {
    const walletName = await init(j);
    console.log(walletName);
    if (!walletName) return alert("No wallet extension found!");

    const walletHandle = await eval("window.cardano." + walletName);
    await walletHandle.enable();

    // walletEssentials expects helios.Value class passed in previous code,
    // but we only need walletData.walletHelper etc.
    walletData = await walletEssentials(
      walletName,
      helios.Cip30Wallet,
      helios.WalletHelper,
      helios.Value,
      txPrerequisites.minAda,
      j
    );
    console.log("wallet data: ", walletData);
    wallet = walletName;

    walletAddressEl.textContent = shortAddressFunc(walletData);
    console.log("Wallet connected:", walletAddressEl.textContent);
  } catch (err) {
    console.error("Wallet connect error:", err);
    alert("Error connecting wallet.");
  }
});

// ===========================
//  Create Campaign
// ===========================
document
  .getElementById("createCampaignBtn")
  .addEventListener("click", async () => {
    if (!walletData) return alert("Connect your wallet first!");

    try {
      const walletHelper = walletData.walletHelper;
      const changeAddr = await walletHelper.changeAddress;
      console.log("Wallet change address:", changeAddr.toBech32());

      // Try to extract PubKeyHash
      let beneficiaryPkh = null;

      if (changeAddr.credential && changeAddr.credential.hash) {
        beneficiaryPkh = changeAddr.credential.hash.bytes;
        console.log(
          "✅ Found PubKeyHash from credential:",
          helios.bytesToHex(beneficiaryPkh)
        );
      } else if (changeAddr.pubKeyHash) {
        beneficiaryPkh = changeAddr.pubKeyHash.bytes;
        console.log(
          "✅ Found PubKeyHash from pubKeyHash field:",
          helios.bytesToHex(beneficiaryPkh)
        );
      } else {
        const parsed = helios.Address.fromBech32(changeAddr.toBech32());
        if (parsed.credential && parsed.credential.hash) {
          beneficiaryPkh = parsed.credential.hash.bytes;
          console.log(
            "✅ Derived PubKeyHash manually:",
            helios.bytesToHex(beneficiaryPkh)
          );
        }
      }

      if (!beneficiaryPkh) {
        throw new Error(
          "Could not extract PubKeyHash — unsupported wallet address type."
        );
      }
      // Convert Date.now() to BigInt properly
      const deadline = BigInt(Date.now()) + 1000n * 60n * 60n * 24n * 3n; // 3 days from now
      const goal = 50_000_000n; // 50 ADA (in lovelace)

      console.log("beneficiaryPkh:", beneficiaryPkh);
      console.log("deadline:", deadline);
      console.log("goal:", goal);

      // build UPLC data (use ConstrData)
      const uplcDatum = new helios.ConstrData(0, [
        new helios.ByteArrayData(beneficiaryPkh),
        new helios.IntData(deadline),
        new helios.IntData(goal),
        new helios.IntData(0n),
      ]);

      // wrap into a Datum (inline) — TxOutput requires a Datum instance
      const campaignDatum = helios.Datum.inline(uplcDatum);

      console.log("campaignDatum:", campaignDatum);
      // Use the configured minAda for script outputs
      const minAda = txPrerequisites?.minAda;
      const outputValue = minAda;

      console.log("minAda:", minAda);
      console.log("outputValue:", outputValue);

      const networkParams = new hlib.NetworkParams(
        await fetch(txPrerequisites.networkParamsUrl).then((response) =>
          response.json()
        )
      );

      j.log({ networkParams });
      console.log("networkParams:", networkParams);

      const tx = new helios.Tx();
      // Add toCbor method to transaction if it doesn't exist
      if (!tx.toCbor && tx.toCborHex) {
        tx.toCbor = function () {
          return helios.hexToBytes(this.toCborHex());
        };
      }
      tx.addOutput(
        new helios.TxOutput(
          scriptAddress,
          new helios.Value(outputValue),
          campaignDatum
        )
      );
      tx.addSigner(beneficiaryPkh);

      const rawUtxos = await walletData.walletHelper.getUtxos();
      console.log("UTXOs from wallet:", rawUtxos);
      const flatUtxos = rawUtxos.flat(); // ✅ flatten nested arrays
      console.log("Flattened UTXOs:", flatUtxos);

      // finalize/sign/submit (these helpers rely on coxylib)
      console.log("tx.toCborHex:", typeof tx.toCborHex);
      // try {
      //   const txBeforeFinal = tx.dump();
      //   j.log({ txBeforeFinal });
      //   await tx.finalize(networkParams, changeAddr, flatUtxos); // netwerk , changeAdd, utxo
      //   const signed = await walletData.walletAPI.signTx(tx);
      //   const txR = await walletData.walletAPI.submitTx(signed);
      //   const txHash = txR.hex;
      //   alert(`✅ Campaign created successfully! TxHash: ${txHash}`);
      //   console.log("✅ Campaign initialized:", txHash);
      // } catch (err) {
      //   alert("Failed to create campaign: " + err.message);
      //   throw console.error("submit tx failed", err);
      // }
      // await txEnd(tx, flatUtxos, changeAddr, walletData);

      const txComplete = await tx.finalize(
        networkParams,
        changeAddr,
        flatUtxos
      );
      // 3. Get CBOR hex from finalized tx
      const txCborHex = txComplete.toCborHex();
      console.log("CBOR hex preview:", txCborHex.slice(0, 120) + "...");

      // 4. Sign using wallet API (pass CBOR hex, NOT Tx object)
      const signed = await walletData.walletAPI.signTx(txCborHex, true);

      // 5. Submit the transaction
      const hash = await walletData.walletAPI.submitTx(signed);

      alert(`✅ Transaction submitted! Hash: ${hash}`);
    } catch (err) {
      console.error("Create campaign error:", err);
      alert("Failed to create campaign: " + err.message);
    }
  });

// ===========================
//  Fetch Campaign Info
// ===========================
async function fetchCampaign() {
  try {
    if (!walletData) return alert("Connect your wallet first!");
    const walletHelper = walletData.walletHelper || walletData.helper;
    if (!walletHelper) return alert("Wallet helper not found.");

    const utxos = await walletHelper.getUtxos(scriptAddress);
    console.log("Fetched UTXOs:", utxos);

    // Find campaign datum
    // NOTE: some wallet helpers return datum in different fields; adapt if necessary
    const utxo = utxos.find((u) => u.origOutput?.datum !== null);
    if (!utxo) {
      alert("No campaign UTXO found.");
      return;
    }

    const datumObj = utxo.origOutput.datum;
    if (!datumObj) {
      alert("UTxO missing datum");
      return;
    }

    const datum = datumObj.data;
    const beneficiary = datum.fields[0].bytes;
    const deadline = datum.fields[1].int;
    const goal = datum.fields[2].int;
    const totalDonated = datum.fields[3].int;

    // convert BigInt values to numbers for UI safely
    document.getElementById("goalAmount").innerText = Number(goal) / 1_000_000;
    document.getElementById("totalDonated").innerText =
      Number(totalDonated) / 1_000_000;
    document.getElementById("deadline").innerText = new Date(
      Number(deadline)
    ).toLocaleString();
    document.getElementById("progressBar").value =
      (Number(totalDonated) / Number(goal)) * 100;

    console.log("✅ Campaign datum:", {
      beneficiary,
      deadline,
      goal,
      totalDonated,
    });
  } catch (err) {
    console.error("Fetch campaign error:", err);
    alert("Failed to fetch campaign.");
  }
}

// // ===========================
// //  Imports & Globals
// // ===========================
// import { cborHex, txEnd } from "./static.js";
// import * as helios from "./helios.js";
// import {
//   init,
//   walletEssentials,
//   addressFunc,
//   shortAddressFunc,
//   txPrerequisites,
//   hlib,
//   getNetworkParams,
// } from "./coxylib.js";
// import { j } from "./jimba.js";

// const response = await fetch("../asset/datum.json");
// const datumJson = await response.json();

// // Replace with your real compiled CBOR hex
// const CAMPAIGN_CBOR = cborHex;
// console.log(
//   Object.keys(helios).filter((k) => k.toLowerCase().includes("program"))
// );
// console.log(typeof helios.UplcProgram.fromCbor);
// console.log("Helios version:", helios.VERSION);

// const validator = helios.UplcProgram.fromCbor(CAMPAIGN_CBOR);
// console.log(validator);

// const scriptHash = validator.validatorHash;
// console.log(scriptHash);
// const scriptAddress = helios.Address.fromValidatorHash(validator.validatorHash);
// console.log("✅ Script Address:", scriptAddress.toBech32());

// let wallet = null;
// let walletData = null;

// // ===========================
// //  Connect Wallet
// // ===========================
// const connectWalletBtn = document.getElementById("connectWalletBtn");
// const walletAddressEl = document.getElementById("walletAddress");

// connectWalletBtn.addEventListener("click", async () => {
//   try {
//     const walletName = await init(j);
//     console.log(walletName);
//     if (!walletName) return alert("No wallet extension found!");

//     const walletHandle = await eval("window.cardano." + walletName);
//     await walletHandle.enable();

//     // walletEssentials expects helios.Value class passed in previous code,
//     // but we only need walletData.walletHelper etc.
//     walletData = await walletEssentials(
//       walletName,
//       helios.Cip30Wallet,
//       helios.WalletHelper,
//       helios.Value,
//       txPrerequisites.minAda,
//       j
//     );
//     console.log("wallet data: ", walletData);
//     wallet = walletName;

//     const bech32Addr = await addressFunc(walletData);
//     walletAddressEl.textContent = shortAddressFunc(bech32Addr);
//     console.log("Wallet connected:", bech32Addr);
//   } catch (err) {
//     console.error("Wallet connect error:", err);
//     alert("Error connecting wallet.");
//   }
// });

// // ===========================
// //  Create Campaign
// // ===========================
// // ---------- helper near top of file ----------
// /**
//  * Convert JSON datum (CIP-006) to a Helios data object, with fallbacks.
//  * datumJson should look like:
//  * { "constructor": 0, "fields": [ { "bytes": "..." }, { "int": 123 }, ... ] }
//  */
// function datumJsonToHelios(datumJson) {
//   // Prefer provided conversion helper if available
//   if (typeof helios.ConstrData?.fromJson === "function") {
//     return helios.ConstrData.fromJson(datumJson);
//   }

//   // Fallback: try to construct ConstrData with the raw fields
//   const ctor = datumJson.constructor ?? datumJson["constructor"] ?? 0;
//   const fields = (datumJson.fields || []).map((f) => {
//     if (f.bytes !== undefined) {
//       return new helios.ByteArrayData(f.bytes);
//     } else if (f.int !== undefined) {
//       // ensure BigInt where appropriate
//       const i = typeof f.int === "bigint" ? f.int : BigInt(f.int);
//       return new helios.IntData(i);
//     } else if (f.list !== undefined) {
//       // basic list -> ListData fallback
//       const arr = f.list.map((it) => {
//         if (it.bytes !== undefined) return new helios.ByteArrayData(it.bytes);
//         if (it.int !== undefined) return new helios.IntData(BigInt(it.int));
//         return it;
//       });
//       return new helios.ListData(arr);
//     } else {
//       // if unknown structure, pass through (may break)
//       return f;
//     }
//   });

//   // different Helios builds expose different constructors names:
//   // try ConstrData, Constr, DataConstr, UplcData etc. Check what's available.
//   const ConstrCtor =
//     helios.ConstrData || helios.DataConstr || helios.Constr || helios.UplcData;
//   if (!ConstrCtor)
//     throw new Error("No ConstrData constructor available in helios");

//   return new ConstrCtor(ctor, fields);
// }

// // ---------- createCampaign handler (replace your existing handler) ----------
// document
//   .getElementById("createCampaignBtn")
//   .addEventListener("click", async () => {
//     if (!walletData) return alert("Connect your wallet first!");

//     try {
//       const walletHelper = walletData.walletHelper;
//       const changeAddr = await walletHelper.changeAddress;
//       console.log(
//         "Wallet change address:",
//         changeAddr.toBech32?.() ?? changeAddr
//       );

//       // load static JSON datum (already imported as datumJson at top of your file)
//       console.log("Loaded JSON datum:", datumJson);

//       // Convert JSON -> Helios ConstrData (with fallbacks)
//       let uplcDatum;
//       try {
//         uplcDatum = datumJsonToHelios(datumJson);
//         console.log("Converted JSON -> Helios datum value:", uplcDatum);
//       } catch (e) {
//         console.error("Failed to convert JSON datum to Helios data:", e);
//         throw new Error(
//           "Datum conversion failed: " + (e?.message || String(e))
//         );
//       }

//       // Wrap into a Datum instance if possible (Datum.inline preferred)
//       let campaignDatumInline = null;
//       let campaignDatumHash = null;

//       // Try inline datum first
//       try {
//         if (typeof helios.Datum?.inline === "function") {
//           campaignDatumInline = helios.Datum.inline(uplcDatum);
//           console.log("Using inline datum:", campaignDatumInline);
//         } else if (typeof helios.Datum === "function") {
//           // some helios builds use `new Datum(...)`
//           try {
//             campaignDatumInline = new helios.Datum(uplcDatum);
//             console.log("Using new Datum(...) inline:", campaignDatumInline);
//           } catch (inner) {
//             // fallback to hash path below
//             campaignDatumInline = null;
//           }
//         }
//       } catch (e) {
//         console.warn("Inline Datum not supported / produced error:", e);
//         campaignDatumInline = null;
//       }

//       // If inline not possible, compute datum hash (so output uses OutputDatumHash).
//       if (!campaignDatumInline) {
//         // Try Helios-provided hash util
//         if (typeof helios.hashData === "function") {
//           campaignDatumHash = helios.hashData(uplcDatum);
//         } else if (typeof helios.Datum?.hash === "function") {
//           campaignDatumHash = helios.Datum.hash(uplcDatum);
//         } else if (uplcDatum?.toCbor) {
//           // If uplcDatum can produce CBOR bytes, hash manually (if hash util missing you'll need to compute offline)
//           // Note: we try to avoid this path because many helios builds don't expose low level helpers.
//           try {
//             const bytes = uplcDatum.toCbor().bytes;
//             // helios.bytesToHex exists in many versions; but we need an actual datum hash object for TxOutput
//             if (typeof helios.hash === "function") {
//               campaignDatumHash = helios.hash(bytes);
//             } else {
//               // fallback: set raw bytes (some helios TxOutput constructors accept a Buffer/Hex)
//               campaignDatumHash = bytes;
//             }
//           } catch (err) {
//             console.warn(
//               "Could not derive datum hash from datum.toCbor():",
//               err
//             );
//           }
//         }

//         if (!campaignDatumHash) {
//           console.warn(
//             "Could not compute datum hash client-side; trying to proceed with inline and hope finalize doesn't require Datum.toCbor."
//           );
//         } else {
//           console.log("Using datum hash:", campaignDatumHash);
//         }
//       }

//       // Use minAda configured in your txPrerequisites
//       const minAda = txPrerequisites.minAda;
//       const outputValue = new helios.Value(minAda);
//       console.log("Will send output value (minAda):", outputValue);

//       // Build tx
//       const tx = new helios.Tx();

//       // Branch: if we have inline datum, use that; otherwise use datum hash (OutputDatumHash)
//       if (campaignDatumInline) {
//         tx.addOutput(
//           new helios.TxOutput(scriptAddress, outputValue, campaignDatumInline)
//         );
//         console.log("Added script output with inline datum");
//       } else if (campaignDatumHash) {
//         // Create a TxOutput where the output's datum is a hash object (varies by helios impl)
//         // Many helios versions accept { hash: <DatumHash> } or a DatumHash object; adapt to what's available in your helios.
//         let datumHashObj = campaignDatumHash;
//         // If hash is a raw hex string, some TxOutput constructors will accept it
//         if (typeof campaignDatumHash === "object" && campaignDatumHash.hex) {
//           datumHashObj = campaignDatumHash;
//         } else if (
//           Array.isArray(campaignDatumHash) &&
//           campaignDatumHash.length
//         ) {
//           // bytes -> try make DatumHash object if constructor available
//           if (typeof helios.DatumHash === "function") {
//             try {
//               datumHashObj = new helios.DatumHash(campaignDatumHash);
//             } catch (e) {
//               // ignore
//             }
//           }
//         }
//         tx.addOutput(
//           new helios.TxOutput(scriptAddress, outputValue, datumHashObj)
//         );
//         console.log(
//           "Added script output with datum hash (OutputDatumHash). Remember: datum bytes must be provided when spending later."
//         );
//       } else {
//         // Last resort: attempt to use uplcDatum directly (may still call toCbor later)
//         tx.addOutput(
//           new helios.TxOutput(scriptAddress, outputValue, uplcDatum)
//         );
//         console.log("Added script output with raw uplcDatum (last-resort).");
//       }

//       // Get wallet UTxOs, flatten, and send to txEnd
//       const rawUtxos = await walletData.walletHelper.getUtxos();
//       const flatUtxos = Array.isArray(rawUtxos.flat)
//         ? rawUtxos.flat()
//         : rawUtxos; // support older arrays
//       console.log("Flattened UTXOs:", flatUtxos);

//       // finalize / sign / submit via your helper. txEnd expects (tx, spareUtxos, changeAddr, walletData)
//       await txEnd(tx, flatUtxos, changeAddr, walletData);

//       alert(
//         "✅ Campaign creation flow finished (submitted). If using datum-hash fallback, ensure the full datum is available during spends."
//       );
//     } catch (err) {
//       console.error("Create campaign error:", err);
//       alert("Failed to create campaign: " + (err?.message || err));
//     }
//   });
// // ===========================
// //  Donate Function
// // ===========================
// document.getElementById("donateBtn").addEventListener("click", async () => {
//   const amount = parseFloat(document.getElementById("donationAmount").value);
//   if (!walletData) return alert("Connect your wallet first!");
//   if (isNaN(amount) || amount <= 0)
//     return alert("Enter a valid donation amount.");

//   const walletHelper = walletData.walletHelper;

//   try {
//     const utxos = await walletHelper.getUtxos(scriptAddress);
//     console.log(utxos);

//     const utxo = utxos.find((u) => u.origOutput?.datum !== undefined);
//     if (!utxo) return alert("No campaign UTXO found.");

//     const datum = utxo.origOutput.datum.data;
//     const fields = datum.fields;

//     if (!fields || fields.length < 4) {
//       alert("Datum structure is incomplete.");
//       console.warn("Datum fields:", fields);
//       return;
//     }
//     const beneficiary = datum.fields[0].bytes;
//     const deadline = datum.fields[1].int;
//     const goal = datum.fields[2].int;
//     const totalDonated = datum.fields[3].int;

//     // donation in lovelace as BigInt
//     const donationLovelace = BigInt(Math.round(amount * 1_000_000));

//     // new total donated
//     const newTotal = totalDonated + donationLovelace;

//     // Build new datum (same structure)
//     const newDatum = new helios.DataConstr(0, [
//       new helios.ByteArrayData(beneficiary),
//       new helios.IntData(deadline),
//       new helios.IntData(goal),
//       new helios.IntData(newTotal),
//     ]);

//     // Redeemer = Donate (constructor 0)
//     const redeemer = new helios.DataConstr(0, []);

//     // The script UTxO must hold minAda + total funds. We'll rebuild the script output with minAda + newTotal
//     const minAda = txPrerequisites.minAda;
//     const newScriptValue = new helios.Value(minAda + newTotal);

//     const tx = new helios.Tx();
//     tx.attachScript(validator);
//     tx.addInput(utxo, redeemer);

//     // Add output back to script with updated datum and updated value
//     tx.addOutput(new helios.TxOutput(scriptAddress, newScriptValue, newDatum));

//     // finalize/sign/submit
//     await tx.finalize(walletHelper);
//     const signed = await walletHelper.sign(tx);
//     const txHash = await walletHelper.submitTx(signed);

//     alert(`Donation successful! TxHash: ${txHash}`);
//     fetchCampaign(); // refresh
//   } catch (err) {
//     console.error("Donation error:", err);
//     alert("Error sending donation: " + (err?.message || err));
//   }
// });

// // ===========================
// //  Withdraw Function
// // ===========================
// document.getElementById("withdrawBtn").addEventListener("click", async () => {
//   if (!walletData) return alert("Connect your wallet first!");
//   const walletHelper = walletData.walletHelper;

//   try {
//     const utxos = await walletHelper.getUtxos(scriptAddress);
//     const utxo = utxos.find((u) => u.origOutput?.datum !== undefined);
//     if (!utxo) return alert("No campaign UTXO found.");

//     const datum = utxo.origOutput.datum.data;
//     const beneficiary = datum.fields[0].bytes;
//     const goal = datum.fields[2].int;
//     const totalDonated = datum.fields[3].int;

//     const walletPkh = walletHelper.changeAddress.pubKeyHash.hex;
//     if (walletPkh !== helios.bytesToHex(beneficiary)) {
//       return alert("Only the beneficiary can withdraw!");
//     }

//     const redeemer = new helios.DataConstr(1, []); // Withdraw

//     const tx = new helios.Tx();
//     tx.attachScript(validator);
//     tx.addInput(utxo, redeemer);

//     // Use the original utxo.value so we transfer everything that was in the script output
//     tx.addOutput(new helios.TxOutput(walletHelper.changeAddress, utxo.value));

//     await tx.finalize(walletHelper);
//     const signed = await walletHelper.sign(tx);
//     const txHash = await walletHelper.submitTx(signed);

//     alert(`Withdraw successful! TxHash: ${txHash}`);
//     fetchCampaign();
//   } catch (err) {
//     console.error("Withdraw error:", err);
//     alert("Withdraw failed: " + (err?.message || err));
//   }
// });

// // ===========================
// //  Refund Function
// // ===========================
// document.getElementById("refundBtn").addEventListener("click", async () => {
//   if (!walletData) return alert("Connect your wallet first!");
//   const walletHelper = walletData.walletHelper;

//   try {
//     const utxos = await walletHelper.getUtxos(scriptAddress);
//     const utxo = utxos.find((u) => u.origOutput?.datum !== undefined);
//     if (!utxo) return alert("No campaign UTXO found.");

//     const datum = utxo.origOutput.datum.data;
//     const deadline = datum.fields[1].int;
//     const goal = datum.fields[2].int;
//     const totalDonated = datum.fields[3].int;

//     const now = BigInt(Date.now());
//     if (totalDonated >= goal) return alert("Goal met — no refund allowed.");
//     if (now < deadline) return alert("Deadline not passed yet!");

//     const redeemer = new helios.DataConstr(2, []); // Refund

//     const tx = new helios.Tx();
//     tx.attachScript(validator);
//     tx.addInput(utxo, redeemer);

//     // Refund to sender — use utxo.value to return the full UTxO (includes minAda + donations)
//     tx.addOutput(new helios.TxOutput(walletHelper.changeAddress, utxo.value));

//     await tx.finalize(walletHelper);
//     const signed = await walletHelper.sign(tx);
//     const txHash = await walletHelper.submitTx(signed);

//     alert(`Refund successful! TxHash: ${txHash}`);
//     fetchCampaign();
//   } catch (err) {
//     console.error("Refund error:", err);
//     alert("Error processing refund: " + (err?.message || err));
//   }
// });

// // ===========================
// //  Auto-load campaign on connect
// // ===========================
// connectWalletBtn.addEventListener("click", async () => {
//   // small delay to allow wallet helper to become available
//   setTimeout(fetchCampaign, 2000);
// });
