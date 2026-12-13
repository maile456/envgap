package main

import "os"

func main() {
	level := os.Getenv("LOG_LEVEL")
	_ = os.Getenv("NODE_ENV")
	println(level)
}
