/**
 * This domain allows configuring virtual Bluetooth devices to test
 * the web-bluetooth API.
 *
 * Written by scripts/generate.ts from devtools-protocol 0.0.1781925. Don't edit it.
 * @experimental
 */
import type { Protocol } from "devtools-protocol"
import { command, event, keptOn } from "../internal/definitions.ts"

/**
 * Enable the BluetoothEmulation domain.
 *
 * It stays on until the scope closes, or longer if another part of the program has it on too.
 */
export const enable = /*#__PURE__*/ keptOn<[params: Protocol.BluetoothEmulation.EnableRequest], void>(
  "BluetoothEmulation.enable",
  { method: "BluetoothEmulation.disable", params: {} },
  true
)

/** Set the state of the simulated central. */
export const setSimulatedCentralState = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SetSimulatedCentralStateRequest],
  void
>("BluetoothEmulation.setSimulatedCentralState", true)

/** Disable the BluetoothEmulation domain. */
export const disable = /*#__PURE__*/ command<[], void>("BluetoothEmulation.disable", true)

/**
 * Simulates a peripheral with |address|, |name| and |knownServiceUuids|
 * that has already been connected to the system.
 */
export const simulatePreconnectedPeripheral = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulatePreconnectedPeripheralRequest],
  void
>("BluetoothEmulation.simulatePreconnectedPeripheral", true)

/**
 * Simulates an advertisement packet described in |entry| being received by
 * the central.
 */
export const simulateAdvertisement = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateAdvertisementRequest],
  void
>("BluetoothEmulation.simulateAdvertisement", true)

/**
 * Simulates the response code from the peripheral with |address| for a
 * GATT operation of |type|. The |code| value follows the HCI Error Codes from
 * Bluetooth Core Specification Vol 2 Part D 1.3 List Of Error Codes.
 */
export const simulateGATTOperationResponse = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateGATTOperationResponseRequest],
  void
>("BluetoothEmulation.simulateGATTOperationResponse", true)

/**
 * Simulates the response from the characteristic with |characteristicId| for a
 * characteristic operation of |type|. The |code| value follows the Error
 * Codes from Bluetooth Core Specification Vol 3 Part F 3.4.1.1 Error Response.
 * The |data| is expected to exist when simulating a successful read operation
 * response.
 */
export const simulateCharacteristicOperationResponse = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateCharacteristicOperationResponseRequest],
  void
>("BluetoothEmulation.simulateCharacteristicOperationResponse", true)

/**
 * Simulates the response from the descriptor with |descriptorId| for a
 * descriptor operation of |type|. The |code| value follows the Error
 * Codes from Bluetooth Core Specification Vol 3 Part F 3.4.1.1 Error Response.
 * The |data| is expected to exist when simulating a successful read operation
 * response.
 */
export const simulateDescriptorOperationResponse = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateDescriptorOperationResponseRequest],
  void
>("BluetoothEmulation.simulateDescriptorOperationResponse", true)

/** Adds a service with |serviceUuid| to the peripheral with |address|. */
export const addService = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.AddServiceRequest],
  Protocol.BluetoothEmulation.AddServiceResponse
>("BluetoothEmulation.addService")

/** Removes the service respresented by |serviceId| from the simulated central. */
export const removeService = /*#__PURE__*/ command<[params: Protocol.BluetoothEmulation.RemoveServiceRequest], void>(
  "BluetoothEmulation.removeService",
  true
)

/**
 * Adds a characteristic with |characteristicUuid| and |properties| to the
 * service represented by |serviceId|.
 */
export const addCharacteristic = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.AddCharacteristicRequest],
  Protocol.BluetoothEmulation.AddCharacteristicResponse
>("BluetoothEmulation.addCharacteristic")

/**
 * Removes the characteristic respresented by |characteristicId| from the
 * simulated central.
 */
export const removeCharacteristic = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.RemoveCharacteristicRequest],
  void
>("BluetoothEmulation.removeCharacteristic", true)

/**
 * Adds a descriptor with |descriptorUuid| to the characteristic respresented
 * by |characteristicId|.
 */
export const addDescriptor = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.AddDescriptorRequest],
  Protocol.BluetoothEmulation.AddDescriptorResponse
>("BluetoothEmulation.addDescriptor")

/** Removes the descriptor with |descriptorId| from the simulated central. */
export const removeDescriptor = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.RemoveDescriptorRequest],
  void
>("BluetoothEmulation.removeDescriptor", true)

/** Simulates a GATT disconnection from the peripheral with |address|. */
export const simulateGATTDisconnection = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateGATTDisconnectionRequest],
  void
>("BluetoothEmulation.simulateGATTDisconnection", true)

/**
 * Simulates the ATT MTU exchange procedure from Bluetooth Core Specification
 * Vol 3 Part F 3.4.2 establishing |mtu| for the connection to the peripheral
 * with |address|.
 */
export const simulateGATTMtuChange = /*#__PURE__*/ command<
  [params: Protocol.BluetoothEmulation.SimulateGATTMtuChangeRequest],
  void
>("BluetoothEmulation.simulateGATTMtuChange", true)

/**
 * Event for when a GATT operation of |type| to the peripheral with |address|
 * happened.
 */
export const gattOperationReceived = /*#__PURE__*/ event<
  "BluetoothEmulation.gattOperationReceived",
  Protocol.BluetoothEmulation.GattOperationReceivedEvent
>("BluetoothEmulation.gattOperationReceived")

/**
 * Event for when a characteristic operation of |type| to the characteristic
 * respresented by |characteristicId| happened. |data| and |writeType| is
 * expected to exist when |type| is write.
 */
export const characteristicOperationReceived = /*#__PURE__*/ event<
  "BluetoothEmulation.characteristicOperationReceived",
  Protocol.BluetoothEmulation.CharacteristicOperationReceivedEvent
>("BluetoothEmulation.characteristicOperationReceived")

/**
 * Event for when a descriptor operation of |type| to the descriptor
 * respresented by |descriptorId| happened. |data| is expected to exist when
 * |type| is write.
 */
export const descriptorOperationReceived = /*#__PURE__*/ event<
  "BluetoothEmulation.descriptorOperationReceived",
  Protocol.BluetoothEmulation.DescriptorOperationReceivedEvent
>("BluetoothEmulation.descriptorOperationReceived")
