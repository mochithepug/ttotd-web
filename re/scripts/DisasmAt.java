// Print the disassembly from an address: re/scripts/headless.sh -process Tod_e.exe -noanalysis -scriptPath re/scripts \
//   -postScript DisasmAt.java <out file> <hex address> <count> [<hex address> <count> ...]
//@category TTOTD
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.Instruction;
import java.io.File;
import java.io.PrintWriter;

public class DisasmAt extends GhidraScript {
    @Override
    protected void run() throws Exception {
        String[] args = getScriptArgs();
        try (PrintWriter w = new PrintWriter(new File(args[0]))) {
            for (int i = 1; i + 1 < args.length; i += 2) {
                Address a = toAddr(Long.parseLong(args[i], 16));
                int n = Integer.parseInt(args[i + 1]);
                w.println("== " + a);
                Instruction ins = getInstructionAt(a);
                if (ins == null) { disassemble(a); ins = getInstructionAt(a); }
                for (int k = 0; k < n && ins != null; k++) {
                    w.println(ins.getAddress() + "  " + ins);
                    ins = ins.getNext();
                }
            }
        }
    }
}
