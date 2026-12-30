package dev.codingkit.kotlin

import java.io.PrintWriter
import kotlin.system.exitProcess

fun main(args: Array<String>) {
    val out = PrintWriter(System.out, true)
    val err = PrintWriter(System.err, true)
    val code = Cli.run(args.toList(), out, err)
    exitProcess(code)
}
